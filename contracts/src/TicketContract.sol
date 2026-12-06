// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

contract TicketContract is ERC721, Ownable, EIP712 {
    // Custom Error -> untuk menunjukkan pesan error jika kondis error terpenuhi
    error EventAlreadyExists(uint256 eventId); // error jika event yang sama sudah pernah dibuat
    error EventNotFound(uint256 eventId); // error jika event tidak ditemukan
    error CategoryAlreadyExist(uint256 eventId, uint256 categoryId); // error jika kateogrinya sudah ada duluan
    error EventAlreadyPassed(); // waktu pelaksanaann event udah lewat
    error EmptyIssuerWalletAddress(); // error jika alamat penyelenggara kosong
    error ForbiddenZero(); // nilai 0 yang tidak diijinkan untuk semua variabel
    error NotAuthorized(); // error jika yang memanggil fungsi bukan owner atau organizer

    error CategoryNotFound(uint256 eventId, uint256 categoryId);
    error SalesClosed();
    error QuotaExceeded();
    error MaxPerWalletExceeded();
    error TicketNotFound(uint256 tokenId);
    error TicketAlreadyUsed(uint256 tokenId);
    error InvalidSignature();
    error NonceAlreadyUsed(uint256 nonce);
    error SystemSignerNotSet();
    error TransferNotAllowed(); // transfer  token di luar MarketplaceContract
    error SalesNotStarted(uint64 saleStartTime); // flsh sale blm dibuka
    error InvalidSaleStartTime(); // jam buka >= jam event alias salah setup waktu start flash sale

    // Struct
    // struct itu seperti class untuk mendefinisikan sebuah object, ebdanya dengan class adalah tidak bisa memiliki fungsi / perilaku di dalamnya dan hanya pasif sebagai wadah
    struct CreateEventInput {
        uint256 eventId;
        address organizer;
        uint64 organizerId;
        string organizerName;
        string eventName;
        string venueLocation;
        uint64 eventTimestamp;
        uint32 maxPerWallet;
        string eventURI;
    }

    struct EventInfo {
        bool exists;
        address organizer;
        uint64 organizerId;
        uint64 eventTimestamp;
        uint32 maxPerWallet;
        bool salesOpen;
        uint64 saleStartTime; // 0 = langsung dibuka, >0 = flash sale dibuka sudah berapa deitk dari titik ini
        string organizerName;
        string eventName;
        string venueLocation;
        string eventURI;
    }

    struct TicketCategory {
        bool exists;
        uint96 price;
        uint32 quota;
        uint32 preMinted;
        uint32 sold;
        string name;
    }

    struct TicketRecord {
        uint256 eventId;
        uint256 categoryId;
        uint96 originalPrice; // dikunci permanen saat minting, jadi calo tidak bisa markup harga nantinya
        bool used; // status check i di lokasi acara
        uint64 purchasedAt;
    }

    struct TicketInfo {
        uint256 tokenId;
        uint256 eventId;
        uint256 categoryId;
        string eventName;
        string categoryName;
        string organizerName;
        string eventURI;
        address owner;
        bytes32 ownerIdentityHash;
        uint96 originalPrice;
        bool used;
        uint64 purchasedAt;
    }

    address public marketplaceAddress; // alamat kontrak marketplace resmi
    address public systemSigner; // address signer backend yang merilis signature
    uint256 private _nextTokenId; // penghitung ID token NFT
    bytes32 public constant MINT_TYPEHASH =
        keccak256(
            "MintAuth(address to,uint256 eventId,uint256 categoryId,uint256 nonce)"
        );
    mapping(uint256 => TicketRecord) private _tickets; // mapping untuk menyimpan data ticket berdasarkan tokenid
    mapping(address => bytes32) private userIdentities; // data hash KYC KTP (wallet siap, milik identity hash yang mana)
    mapping(uint256 => bool) private usedNonces; // mekanisme anti replay attack signature, jadi nandain kalau nonce ini sudah eprnah dipakai
    mapping(uint256 => EventInfo) private events;
    mapping(uint256 => mapping(uint256 => TicketCategory)) private categories;
    mapping(uint256 => mapping(uint256 => uint256[])) private categoryTokens;
    mapping(uint256 => mapping(address => uint32)) private walletPurchases;
    bool private _inPrimarySale;

    // Event
    // event digunakan untuk menuliskan log langsung ke dalam blockchain
    event EventCreated(
        uint256 indexed eventId,
        address indexed organizer,
        uint64 eventTimestamp,
        uint32 maxPerWallet
    );
    event CategoryCreated(
        uint256 indexed eventId,
        uint256 indexed categoryId,
        uint96 price,
        uint32 quota
    );
    event TicketsPreMinted(
        uint256 indexed eventId,
        uint256 indexed categoryId,
        uint32 count,
        uint32 totalPreMinted
    );
    event TicketMinted(
        uint256 indexed tokenId,
        uint256 indexed eventId,
        uint256 categoryId,
        address indexed buyer,
        uint96 price,
        uint256 seatNumber
    );
    event TicketUsed(
        uint256 indexed tokenId,
        address indexed scanner,
        uint64 timestamp
    );
    event SaleStartTimeSet(uint256 indexed eventId, uint64 saleStartTime);

    // Constructor
    // constructor akan berisi apa nama dari token ERC 721 (NFT) yang dibuat
    constructor()
        ERC721("NFTix", "NFTIX")
        Ownable(msg.sender)
        EIP712("NFTix", "1")
    {}

    function createEvent(CreateEventInput calldata input) external onlyOwner {
        if (input.eventId == 0) {
            // jika tidak ada event id maka revert
            revert ForbiddenZero();
        }
        if (input.organizer == address(0)) {
            // jika tidak ada organizer maka revert
            revert EmptyIssuerWalletAddress();
        }
        if (input.organizerId == 0 || bytes(input.eventName).length == 0) {
            revert ForbiddenZero();
        }
        if (input.eventTimestamp <= block.timestamp) {
            // kalau tanggal event lebih awal daripada pembuatan tiket maka revert
            revert EventAlreadyPassed();
        }
        if (input.maxPerWallet == 0) {
            // jika jumlah maksimal pembelian tiket per wallet adalah 0, amka revert
            revert ForbiddenZero();
        }
        if (events[input.eventId].exists) {
            revert EventAlreadyExists(input.eventId);
        }

        // masukkan nilai ke EventInfo
        EventInfo storage ev = events[input.eventId];
        ev.exists = true;
        ev.organizer = input.organizer;
        ev.organizerId = input.organizerId;
        ev.eventTimestamp = input.eventTimestamp;
        ev.maxPerWallet = input.maxPerWallet;
        ev.salesOpen = true;
        ev.saleStartTime = 0;
        ev.organizerName = input.organizerName;
        ev.eventName = input.eventName;
        ev.venueLocation = input.venueLocation;
        ev.eventURI = input.eventURI;

        // emit log event
        emit EventCreated(
            input.eventId,
            input.organizer,
            input.eventTimestamp,
            input.maxPerWallet
        );
    }

    function addCategory(
        uint256 eventId,
        uint256 categoryId,
        string calldata name,
        uint96 price,
        uint32 quota
    ) external onlyOwner {
        if (!events[eventId].exists) {
            revert EventNotFound(eventId);
        }
        if (
            categoryId == 0 ||
            quota == 0 ||
            price == 0 ||
            bytes(name).length == 0
        ) {
            revert ForbiddenZero();
        }
        if (categories[eventId][categoryId].exists) {
            revert CategoryAlreadyExist(eventId, categoryId);
        }

        // masukkan nilai ke Category
        categories[eventId][categoryId] = TicketCategory({
            exists: true,
            price: price,
            quota: quota,
            preMinted: 0,
            sold: 0,
            name: name
        });

        // emit log event untuk category
        emit CategoryCreated(eventId, categoryId, price, quota);
    }

    function getCategory(
        uint256 eventId,
        uint256 categoryId
    ) external view returns (TicketCategory memory) {
        if (!categories[eventId][categoryId].exists) {
            revert CategoryNotFound(eventId, categoryId);
        }
        return categories[eventId][categoryId];
    }

    function preMint(
        uint256 eventId,
        uint256 categoryId,
        uint32 count
    ) external onlyOwner {
        if (!events[eventId].exists) revert EventNotFound(eventId);
        if (!categories[eventId][categoryId].exists)
            revert CategoryNotFound(eventId, categoryId);
        if (count == 0) revert ForbiddenZero();

        TicketCategory storage cat = categories[eventId][categoryId];
        if (count > cat.quota - cat.preMinted) revert QuotaExceeded();

        // shortcut: stok berada di owner() saat ini; jangan transferOwnership ketika masih ada tiket belum terjual
        address treasury = owner();
        uint96 price = cat.price;

        for (uint32 i = 0; i < count; i++) {
            uint256 seq = ++_nextTokenId;
            uint256 tokenId = (uint256(
                keccak256(abi.encode(eventId, categoryId, seq))
            ) % 900_000_000) + 100_000_000;
            while (_ownerOf(tokenId) != address(0)) {
                tokenId =
                    ((tokenId - 100_000_000 + 1) % 900_000_000) +
                    100_000_000;
            }

            _tickets[tokenId] = TicketRecord({
                eventId: eventId,
                categoryId: categoryId,
                originalPrice: price,
                used: false,
                purchasedAt: 0
            });
            categoryTokens[eventId][categoryId].push(tokenId);
            _mint(treasury, tokenId);
        }

        cat.preMinted += count;
        emit TicketsPreMinted(eventId, categoryId, count, cat.preMinted);
    }

    function setSalesOpen(uint256 eventId, bool open) external {
        if (!events[eventId].exists) {
            revert EventNotFound(eventId);
        }
        // hanya organizer yang boleh membuka penjualan
        if (msg.sender != events[eventId].organizer && msg.sender != owner()) {
            revert NotAuthorized();
        }
        events[eventId].salesOpen = open; // modify salesOpen
    }
    function setSaleStartTime(uint256 eventId, uint64 startTime) external {
        EventInfo storage ev = events[eventId];
        if (!ev.exists) revert EventNotFound(eventId);
        if (msg.sender != ev.organizer && msg.sender != owner())
            revert NotAuthorized();
        if (startTime >= ev.eventTimestamp) revert InvalidSaleStartTime();

        ev.saleStartTime = startTime;
        emit SaleStartTimeSet(eventId, startTime);
    }

    function setMarketplace(address _marketplace) public onlyOwner {
        if (_marketplace == address(0)) {
            revert ForbiddenZero();
        }
        // mengubah alamat marketplace
        marketplaceAddress = _marketplace;
    }
    /// @notice Mendaftarkan hash KYC KTP pengguna ke alamat dompet (UU PDP Compliance)
    function registerIdentity(
        address user,
        bytes32 nikHash
    ) external onlyOwner {
        if (user == address(0)) revert ForbiddenZero();
        if (nikHash == bytes32(0)) revert ForbiddenZero();
        userIdentities[user] = nikHash;
    }
    /// @notice Membaca hash identitas KTP yang terdaftar untuk suatu alamat dompet
    function getUserIdentity(address user) external view returns (bytes32) {
        return userIdentities[user];
    }
    function setSystemSigner(address _signer) public onlyOwner {
        if (_signer == address(0)) {
            revert ForbiddenZero();
        }

        // mengubah sistem signer menjadi signer yg benar
        systemSigner = _signer;
    }

    function mintTicket(
        address to,
        uint256 eventId,
        uint256 categoryId,
        uint256 nonce,
        bytes calldata signature
    ) external returns (uint256) {
        // Guard Input Dasar & systemSigner
        if (to == address(0)) revert ForbiddenZero();
        if (to == owner()) revert TransferNotAllowed();
        if (systemSigner == address(0)) revert SystemSignerNotSet();

        // prevent Replay Attack dengan mengecek nocne udh dipake apa blom
        if (usedNonces[nonce]) revert NonceAlreadyUsed(nonce);

        // Rekonstruksi EIP-712 StructHash & Digest
        bytes32 structHash = keccak256(
            abi.encode(MINT_TYPEHASH, to, eventId, categoryId, nonce)
        );
        bytes32 digest = _hashTypedDataV4(structHash);

        // VerifikasiSignature On-Chain
        address signer = ECDSA.recover(digest, signature);
        if (signer != systemSigner) revert InvalidSignature();

        // Kunci nonce secara on-chain (bisa dipakai 1 kali) supaya nonce inig abisa dipake lagi
        usedNonces[nonce] = true;

        // Validasi status acara dan kategori
        if (!events[eventId].exists) revert EventNotFound(eventId);
        if (!events[eventId].salesOpen) revert SalesClosed();
        if (block.timestamp < events[eventId].saleStartTime)
            revert SalesNotStarted(events[eventId].saleStartTime);
        if (!categories[eventId][categoryId].exists)
            revert CategoryNotFound(eventId, categoryId);

        TicketCategory storage cat = categories[eventId][categoryId];
        if (cat.sold >= cat.preMinted) revert QuotaExceeded();

        uint256 tokenId = categoryTokens[eventId][categoryId][cat.sold];
        cat.sold++;

        _inPrimarySale = true;
        _transfer(owner(), to, tokenId);
        _inPrimarySale = false;

        // Tulsikan event lgo ek blockchain
        emit TicketMinted(
            tokenId,
            eventId,
            categoryId,
            to,
            cat.price,
            cat.sold
        );

        // kembalikan ID token yang baru dibuat
        return tokenId;
    }

    // helper untuk memeriksa apakah nonce tertentu sudah pernah digunakan
    function isNonceUsed(uint256 nonce) external view returns (bool) {
        return usedNonces[nonce];
    }

    function markUsed(uint256 tokenId) external {
        address tokenOwner = _ownerOf(tokenId);
        if (tokenOwner == address(0)) {
            // cek apakah tokenId valid
            revert TicketNotFound(tokenId);
        }
        if (_tickets[tokenId].used) {
            revert TicketAlreadyUsed(tokenId);
        }

        // hanya pemilik tiket, organizer event, dan owner kontrak yang boleh redeem ticket (update status markUsed)
        uint256 eventId = _tickets[tokenId].eventId;
        if (
            msg.sender != tokenOwner &&
            msg.sender != events[eventId].organizer &&
            msg.sender != owner()
        ) {
            revert NotAuthorized();
        }
        _tickets[tokenId].used = true; // update status menjadi sudah dipakai
        emit TicketUsed(tokenId, msg.sender, uint64(block.timestamp)); // emit = mengirimkan tulisan bahwa tiket sudha diredeem
    }

    // membaca halaman "My Ticket" dan "Verify Ticket"
    function getTicket(
        uint256 tokenId
    ) external view returns (TicketInfo memory info) {
        address tokenOwner = _ownerOf(tokenId);
        if (tokenOwner == address(0)) revert TicketNotFound(tokenId);

        TicketRecord storage t = _tickets[tokenId];
        EventInfo storage ev = events[t.eventId];

        info.tokenId = tokenId;
        info.eventId = t.eventId;
        info.categoryId = t.categoryId;
        info.eventName = ev.eventName;
        info.categoryName = categories[t.eventId][t.categoryId].name;
        info.organizerName = ev.organizerName;
        info.eventURI = ev.eventURI;
        info.owner = tokenOwner;
        info.ownerIdentityHash = userIdentities[tokenOwner];
        info.originalPrice = t.originalPrice;
        info.used = t.used;
        info.purchasedAt = t.purchasedAt;
    }

    function tokenURI(
        uint256 tokenId
    ) public view override returns (string memory) {
        _requireOwned(tokenId);
        return events[_tickets[tokenId].eventId].eventURI;
    }

    // function ini nantinya akan dibaca oleh MarketplaceContract untuk cek tanggal event
    function getEvent(
        uint256 eventId
    ) external view returns (EventInfo memory) {
        if (!events[eventId].exists) revert EventNotFound(eventId);
        return events[eventId];
    }

    function getWalletPurchases(
        uint256 eventId,
        address wallet
    ) external view returns (uint32) {
        return walletPurchases[eventId][wallet];
    }

    // marketplace = operator otomatis -> marketplace jadi pihak yg punya otortias tertinggi dalam kontrol NFT
    function isApprovedForAll(
        address tokenOwner,
        address operator
    ) public view override returns (bool) {
        if (
            marketplaceAddress != address(0) && operator == marketplaceAddress
        ) {
            return true;
        }
        return super.isApprovedForAll(tokenOwner, operator);
    }

    // seluruh perpindahan token (mint, transfer, burn) akan dilewatkan function ini
    function _update(
        address to,
        uint256 tokenId,
        address auth
    ) internal override returns (address) {
        address from = _ownerOf(tokenId);

        // mint dan burn tidak dibatasi di sini
        if (from != address(0) && to != address(0)) {
            TicketRecord storage t = _tickets[tokenId];
            if (t.used) revert TicketAlreadyUsed(tokenId);

            uint256 eventId = t.eventId;
            if (walletPurchases[eventId][to] >= events[eventId].maxPerWallet)
                revert MaxPerWalletExceeded();

            if (_inPrimarySale && from == owner()) {
                walletPurchases[eventId][to]++;
                t.purchasedAt = uint64(block.timestamp);
            } else if (msg.sender == marketplaceAddress && from != owner()) {
                walletPurchases[eventId][from]--;
                walletPurchases[eventId][to]++;
                t.purchasedAt = uint64(block.timestamp);
            } else {
                revert TransferNotAllowed();
            }
        }

        return super._update(to, tokenId, auth);
    }
}
