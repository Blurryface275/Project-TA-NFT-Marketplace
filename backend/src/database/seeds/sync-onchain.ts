import * as dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { createPublicClient, createWalletClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import {
  buildCreateEventInput,
  buildEventMetadataPayload,
  formatPinataGatewayUri,
  normalizeOrganizerName,
  planPreMintBatches,
  PRE_MINT_BATCH_SIZE,
} from '../../events/event-chain.domain';
import { TICKET_CONTRACT_ABI as BASE_TICKET_ABI } from '../../tickets/ticket-abi';

// Muat konfigurasi dari file .env
dotenv.config();

// ABI lengkap untuk setSystemSigner, createEvent, addCategory, preMint, getCategory, dan mintTicket
const TICKET_CONTRACT_ABI = [
  ...BASE_TICKET_ABI,
  {
    type: 'function',
    name: 'setSystemSigner',
    inputs: [{ name: '_signer', type: 'address' }],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'systemSigner',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
  },
] as const;

// ERC-721 mengharapkan eventURI berisi JSON metadata (bukan URL gambar). Pakai metadata_uri bila sudah ada,
// kalau belum unggah JSON ke Pinata dan simpan hasilnya di events.metadata_uri.
async function resolveEventUri(
  db: mysql.Connection,
  evt: any,
  organizerName: string,
): Promise<string> {
  if (evt.metadata_uri) return evt.metadata_uri;

  const jwt = process.env.PINATA_JWT;
  if (!jwt) {
    console.warn('⚠️ PINATA_JWT kosong: eventURI memakai URL gambar (bukan JSON metadata).');
    return evt.image_ipfs_cid || '';
  }

  const fileName = `event-meta-${evt.id}.json`;
  const form = new FormData();
  form.append(
    'file',
    new Blob(
      [
        JSON.stringify(
          buildEventMetadataPayload({
            eventName: evt.event_name,
            venueLocation: evt.venue_location || '',
            image: evt.image_ipfs_cid || '',
            category: evt.category,
            startDateIso: new Date(evt.start_date).toISOString(),
            organizerName,
          }),
        ),
      ],
      { type: 'application/json' },
    ),
    fileName,
  );
  form.append('network', 'public');
  form.append('name', fileName);

  const res = await fetch('https://uploads.pinata.cloud/v3/files', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}` },
    body: form,
  });
  if (!res.ok) throw new Error(`Upload metadata Pinata gagal (${res.status}): ${await res.text()}`);

  const cid = ((await res.json()) as { data?: { cid?: string } }).data?.cid;
  if (!cid) throw new Error('Response Pinata tidak menyertakan CID');

  const uri = formatPinataGatewayUri(cid, process.env.PINATA_GATEWAY);
  await db.query('UPDATE events SET metadata_uri = ? WHERE id = ?', [uri, evt.id]);
  return uri;
}

async function syncEventsToBlockchain() {
  const rpcUrl = process.env.SEPOLIA_RPC_URL;
  const privateKey = process.env.ADMIN_PRIVATE_KEY! as `0x${string}`;
  const contractAddress = process.env.TICKET_CONTRACT_ADDRESS! as `0x${string}`;

  const adminAccount = privateKeyToAccount(privateKey);
  console.log(`🔑 Menggunakan Akun Admin: ${adminAccount.address}`);

  const publicClient = createPublicClient({
    chain: sepolia,
    transport: http(rpcUrl),
  });

  const walletClient = createWalletClient({
    account: adminAccount,
    chain: sepolia,
    transport: http(rpcUrl),
  });

  // 1. Validasi & Daftarkan systemSigner jika belum di-set
  const currentSigner = await publicClient.readContract({
    address: contractAddress,
    abi: TICKET_CONTRACT_ABI,
    functionName: 'systemSigner',
  });
  console.log(`🔍 Status systemSigner saat ini on-chain: ${currentSigner}`);

  if (currentSigner.toLowerCase() !== adminAccount.address.toLowerCase()) {
    console.log(`⏳ Mendaftarkan admin sebagai systemSigner di Sepolia...`);
    const signerTx = await walletClient.writeContract({
      address: contractAddress,
      abi: TICKET_CONTRACT_ABI,
      functionName: 'setSystemSigner',
      args: [adminAccount.address],
    });
    console.log(`🚀 Transaksi setSystemSigner terkirim: ${signerTx}`);
    await publicClient.waitForTransactionReceipt({ hash: signerTx });
    console.log(`✅ systemSigner resmi aktif di Sepolia!`);
  } else {
    console.log(`✅ systemSigner sudah sesuai.`);
  }

  // 2. Hubungkan ke Database MySQL
  const dbConnection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_DATABASE || 'nft-marketplace',
  });
  console.log('📦 Mengambil data events dan categories dari MySQL...');

  try {
    const identitiesOnly = process.argv.includes('--identities-only');

    // 2.5. Sinkronkan identitas NIK (registerIdentity) untuk customer yang sudah punya wallet
    console.log('\n🪪 Memeriksa customer dengan wallet aktif untuk registerIdentity...');
    const [customerRows] = await dbConnection.query(
      "SELECT c.id, c.wallet_address, k.nik_hash FROM customers c JOIN kyc_records k ON k.customers_id = c.id WHERE c.wallet_address IS NOT NULL AND c.wallet_address <> '' ORDER BY c.id ASC",
    );
    const customers = customerRows as Array<{
      id: number;
      wallet_address: string;
      nik_hash: string;
    }>;
    console.log(`Ditemukan ${customers.length} wallet customer di database.`);

    for (const cust of customers) {
      const wallet = cust.wallet_address as `0x${string}`;
      const nikHash = cust.nik_hash as `0x${string}`;
      try {
        const currentOnChainHash = await publicClient.readContract({
          address: contractAddress,
          abi: TICKET_CONTRACT_ABI,
          functionName: 'getUserIdentity',
          args: [wallet],
        });

        if (currentOnChainHash.toLowerCase() === nikHash.toLowerCase()) {
          console.log(`  ℹ️ Customer #${cust.id} (${wallet}) sudah terdaftar on-chain.`);
          continue;
        }

        console.log(`  ⏳ Mendaftarkan registerIdentity untuk Customer #${cust.id} (${wallet})...`);
        const idTxHash = await walletClient.writeContract({
          address: contractAddress,
          abi: TICKET_CONTRACT_ABI,
          functionName: 'registerIdentity',
          args: [wallet, nikHash],
        });
        const idReceipt = await publicClient.waitForTransactionReceipt({ hash: idTxHash });
        console.log(
          `  ✅ Identitas Customer #${cust.id} terdaftar di Sepolia! (Blok #${idReceipt.blockNumber}, Tx: ${idTxHash})`,
        );
      } catch (idErr: any) {
        console.warn(
          `  ⚠️ Gagal registerIdentity untuk ${wallet}:`,
          idErr?.shortMessage || idErr?.message || idErr,
        );
      }
    }

    if (identitiesOnly) {
      console.log('\n🎉 SINKRONISASI IDENTITAS SELESAI!');
      return;
    }

    const [eventsRows] = await dbConnection.query('SELECT * FROM events ORDER BY id ASC');
    const events = eventsRows as any[];

    // 3. Daftarkan Event, Kategori, & Pre-Mint Stok Tiket ke Sepolia
    for (const evt of events) {
      const onChainEventId = BigInt(evt.on_chain_event_id);
      const maxPerWallet = Number(evt.max_per_wallet || 1);
      const organizerId = Number(evt.organizers_id || 1);

      const [orgRows] = await dbConnection.query(
        'SELECT organization_name FROM organizers WHERE id = ? LIMIT 1',
        [evt.organizers_id],
      );
      const orgList = orgRows as Array<{ organization_name?: string }>;
      const organizerName = normalizeOrganizerName(orgList?.[0]?.organization_name);

      console.log(`\n==================================================`);
      console.log(`🎪 Memproses Event #${onChainEventId}: ${evt.event_name} (${organizerName})`);

      try {
        console.log(`⏳ Mendaftarkan createEvent #${onChainEventId} ke Sepolia...`);
        const eventUri = await resolveEventUri(dbConnection, evt, organizerName);
        const txHash = await walletClient.writeContract({
          address: contractAddress,
          abi: TICKET_CONTRACT_ABI,
          functionName: 'createEvent',
          args: [
            buildCreateEventInput({
              onChainEventId,
              organizerWallet: adminAccount.address,
              organizerId,
              organizerName,
              eventName: evt.event_name,
              venueLocation: evt.venue_location || '',
              startDate: evt.start_date,
              maxPerWallet,
              eventURI: eventUri,
            }),
          ],
        });
        const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
        console.log(`✅ Event #${onChainEventId} terdaftar di Sepolia! (Blok #${receipt.blockNumber})`);
      } catch (err: any) {
        if (err.message?.includes('EventAlreadyExists') || err.shortMessage?.includes('EventAlreadyExists')) {
          console.log(`ℹ️ Event #${onChainEventId} sudah ada di Sepolia.`);
        } else {
          console.warn(`⚠️ Catatan createEvent #${onChainEventId}:`, err.shortMessage || err.message);
        }
      }

      const [catRows] = await dbConnection.query('SELECT * FROM ticket_categories WHERE events_id = ?', [evt.id]);
      const categories = catRows as any[];

      for (const cat of categories) {
        const categoryId = BigInt(cat.id);
        const categoryName = String(cat.name || 'General Admission').trim() || 'General Admission';
        const price = BigInt(Math.round(Number(cat.price)));
        const quota = Number(cat.quota);
        let categoryAlreadyExisted = false;

        try {
          console.log(`  ⏳ Menambahkan Kategori #${categoryId} (${categoryName})...`);
          const catTxHash = await walletClient.writeContract({
            address: contractAddress,
            abi: TICKET_CONTRACT_ABI,
            functionName: 'addCategory',
            args: [onChainEventId, categoryId, categoryName, price, quota],
          });
          const catReceipt = await publicClient.waitForTransactionReceipt({ hash: catTxHash });
          console.log(`  ✅ Kategori #${categoryId} aktif di Sepolia! (Blok #${catReceipt.blockNumber})`);
        } catch (catErr: any) {
          if (catErr.message?.includes('CategoryAlreadyExist') || catErr.shortMessage?.includes('CategoryAlreadyExist')) {
            categoryAlreadyExisted = true;
            console.log(`  ℹ️ Kategori #${categoryId} sudah ada di Sepolia.`);
          } else {
            console.warn(`  ⚠️ Catatan addCategory:`, catErr.shortMessage || catErr.message);
            continue;
          }
        }

        try {
          let alreadyPreMinted = 0;
          if (categoryAlreadyExisted) {
            const onChainCat = await publicClient.readContract({
              address: contractAddress,
              abi: TICKET_CONTRACT_ABI,
              functionName: 'getCategory',
              args: [onChainEventId, categoryId],
            });
            alreadyPreMinted = Number(onChainCat.preMinted);
          }

          let mintedCursor = alreadyPreMinted;
          for (const batchCount of planPreMintBatches(
            quota,
            alreadyPreMinted,
            PRE_MINT_BATCH_SIZE,
          )) {
            console.log(
              `  ⏳ Pre-mint Kategori #${categoryId} (${mintedCursor + batchCount}/${quota} tiket)...`,
            );
            const preMintTxHash = await walletClient.writeContract({
              address: contractAddress,
              abi: TICKET_CONTRACT_ABI,
              functionName: 'preMint',
              args: [onChainEventId, categoryId, batchCount],
            });
            const preMintReceipt = await publicClient.waitForTransactionReceipt({
              hash: preMintTxHash,
            });
            if (preMintReceipt.status !== 'success') {
              throw new Error(`Transaksi preMint reverted (tx: ${preMintTxHash})`);
            }
            mintedCursor += batchCount;
            console.log(
              `  ✅ Pre-mint batch ${batchCount} tiket selesai (Blok #${preMintReceipt.blockNumber})`,
            );
          }
        } catch (preMintErr: any) {
          console.warn(
            `  ⚠️ Catatan preMint Kategori #${categoryId}:`,
            preMintErr?.shortMessage || preMintErr?.message || preMintErr,
          );
        }
      }
    }

    // 4. Cetak Tiket Otomatis untuk Pesanan yang sudah berstatus 'paid'
    console.log(`\n==================================================`);
    console.log(`🎟️ Memeriksa pesanan dengan status 'paid' di database...`);
    const [paidOrdersRows] = await dbConnection.query(`
      SELECT o.id, o.amount, c.wallet_address, o.ticket_categories_id, tc.events_id, e.on_chain_event_id
      FROM orders o
      JOIN customers c ON o.customers_id = c.id
      JOIN ticket_categories tc ON o.ticket_categories_id = tc.id
      JOIN events e ON tc.events_id = e.id
      WHERE o.status = 'paid'
    `);
    const paidOrders = paidOrdersRows as any[];

    console.log(`Ditemukan ${paidOrders.length} pesanan berstatus paid.`);

    for (const order of paidOrders) {
      console.log(`\n🎫 Memproses cetak tiket untuk Order: ${order.id}`);
      console.log(`   Penerima: ${order.wallet_address}`);
      console.log(`   Event #${order.on_chain_event_id}, Kategori #${order.ticket_categories_id}, Jumlah: ${order.amount}`);

      const qty = Number(order.amount) || 1;
      for (let i = 0; i < qty; i++) {
        const nonce = BigInt(Date.now() * 1000 + i);

        // Sign data EIP-712 dengan akun admin
        const signature = await adminAccount.signTypedData({
          domain: {
            name: 'NFTix',
            version: '1',
            chainId: sepolia.id,
            verifyingContract: contractAddress,
          },
          types: {
            MintAuth: [
              { name: 'to', type: 'address' },
              { name: 'eventId', type: 'uint256' },
              { name: 'categoryId', type: 'uint256' },
              { name: 'nonce', type: 'uint256' },
            ],
          },
          primaryType: 'MintAuth',
          message: {
            to: order.wallet_address as `0x${string}`,
            eventId: BigInt(order.on_chain_event_id),
            categoryId: BigInt(order.ticket_categories_id),
            nonce: nonce,
          },
        });

        console.log(`   ⏳ Mengirim mintTicket ke Sepolia (tiket ${i + 1}/${qty})...`);
        try {
          const mintTxHash = await walletClient.writeContract({
            address: contractAddress,
            abi: TICKET_CONTRACT_ABI,
            functionName: 'mintTicket',
            args: [
              order.wallet_address as `0x${string}`,
              BigInt(order.on_chain_event_id),
              BigInt(order.ticket_categories_id),
              nonce,
              signature,
            ],
          });

          console.log(`   🚀 Transaksi mint terkirim! TxHash: ${mintTxHash}`);
          const mintReceipt = await publicClient.waitForTransactionReceipt({ hash: mintTxHash });
          console.log(`   ✅ Tiket NFT berhasil dicetak di Sepolia! (Blok #${mintReceipt.blockNumber})`);
        } catch (mintErr: any) {
          if (
            mintErr.message?.includes('0xf560625a') ||
            mintErr.message?.includes('MaxPerWalletExceeded')
          ) {
            console.warn(
              `   ⚠️ Ditolak On-Chain: Pembelian tiket melebihi batas maxPerWallet untuk dompet ini (Anti-Scalping Rule).`,
            );
          } else {
            console.warn(
              `   ⚠️ Catatan mintTicket:`,
              mintErr.shortMessage || mintErr.message,
            );
          }
        }
      }
    }

    console.log('\n🎉 SINKRONISASI & PENCETAKAN TIKET SELESAI!');
  } catch (error: any) {
    console.error('❌ Terjadi kesalahan:', error?.shortMessage || error?.message || error);
  } finally {
    await dbConnection.end();
    console.log('✅ Koneksi MySQL ditutup');
  }
}

syncEventsToBlockchain();
