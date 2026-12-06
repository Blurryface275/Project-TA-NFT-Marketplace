// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {TicketContract} from "../src/TicketContract.sol";
import {MarketplaceContract} from "../src/MarketplaceContract.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract TicketContractTest is Test {
    TicketContract public ticket;

    address public owner = makeAddr("owner");
    address public organizer = makeAddr("organizer");
    address public stranger = makeAddr("stranger");
    address public marketplace = makeAddr("marketplace");
    uint256 public signerPrivateKey = 0xA11CE;
    address public signer = vm.addr(signerPrivateKey);
    address public buyer = makeAddr("buyer");

    uint256 public constant EVENT_ID = 1;
    uint256 public constant CATEGORY_ID = 1;
    uint64 public constant ORGANIZER_ID = 7;
    uint96 public constant PRICE = 150_000;
    uint32 public constant QUOTA = 500;
    uint32 public constant MAX_PER_WALLET = 4;
    uint64 public eventTimestamp;

    event EventCreated(uint256 indexed eventId, address indexed organizer, uint64 eventTimestamp, uint32 maxPerWallet);
    event CategoryCreated(uint256 indexed eventId, uint256 indexed categoryId, uint96 price, uint32 quota);
    event TicketsPreMinted(uint256 indexed eventId, uint256 indexed categoryId, uint32 count, uint32 totalPreMinted);
    event TicketUsed(uint256 indexed tokenId, address indexed scanner, uint64 timestamp);

    function setUp() public {
        // block.timestamp diset ke 1_000_000 untuk simulasi waktu pasti
        vm.warp(1_000_000);
        eventTimestamp = uint64(block.timestamp + 7 days);

        // Deploy kontrak oleh akun 'owner'
        vm.prank(owner);
        ticket = new TicketContract();
    }

    function _buildEventInput() internal view returns (TicketContract.CreateEventInput memory) {
        return TicketContract.CreateEventInput({
            eventId: EVENT_ID,
            organizer: organizer,
            organizerId: ORGANIZER_ID,
            organizerName: "Soundfest Organizer",
            eventName: "Soundfest Jakarta 2027",
            venueLocation: "Gelora Bung Karno",
            eventTimestamp: eventTimestamp,
            maxPerWallet: MAX_PER_WALLET,
            eventURI: "ipfs://QmTestEvent"
        });
    }

    function _preMintAndCollectIds(
        uint256 eventId,
        uint256 categoryId,
        uint32 count
    ) internal returns (uint256[] memory tokenIds) {
        bytes32 transferSig = keccak256("Transfer(address,address,uint256)");
        vm.recordLogs();
        vm.prank(owner);
        ticket.preMint(eventId, categoryId, count);
        Vm.Log[] memory entries = vm.getRecordedLogs();

        tokenIds = new uint256[](count);
        uint256 idx = 0;
        for (uint256 i = 0; i < entries.length; i++) {
            if (entries[i].topics.length == 4 && entries[i].topics[0] == transferSig) {
                tokenIds[idx++] = uint256(entries[i].topics[3]);
            }
        }
        assertEq(idx, count);
    }

    // =========================================================================
    // 1. Initial State Tests
    // =========================================================================

    function test_InitialState() public view {
        assertEq(ticket.name(), "NFTix");
        assertEq(ticket.symbol(), "NFTIX");
        assertEq(ticket.owner(), owner);
        assertEq(ticket.marketplaceAddress(), address(0));
        assertEq(ticket.systemSigner(), address(0));
    }

    // =========================================================================
    // 2. createEvent Tests
    // =========================================================================

    function test_CreateEvent_Success() public {
        TicketContract.CreateEventInput memory input = _buildEventInput();

        vm.prank(owner);
        vm.expectEmit(true, true, false, true, address(ticket));
        emit EventCreated(EVENT_ID, organizer, eventTimestamp, MAX_PER_WALLET);
        ticket.createEvent(input);

        TicketContract.EventInfo memory ev = ticket.getEvent(EVENT_ID);
        assertTrue(ev.exists);
        assertEq(ev.organizer, organizer);
        assertEq(ev.organizerId, ORGANIZER_ID);
        assertEq(ev.organizerName, "Soundfest Organizer");
        assertEq(ev.eventName, "Soundfest Jakarta 2027");
        assertEq(ev.venueLocation, "Gelora Bung Karno");
        assertEq(ev.eventTimestamp, eventTimestamp);
        assertEq(ev.maxPerWallet, MAX_PER_WALLET);
        assertTrue(ev.salesOpen);
        assertEq(ev.saleStartTime, 0);
        assertEq(ev.eventURI, "ipfs://QmTestEvent");
    }

    function test_CreateEvent_RevertIf_NotOwner() public {
        TicketContract.CreateEventInput memory input = _buildEventInput();
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        ticket.createEvent(input);
    }

    function test_CreateEvent_RevertIf_EventIdZero() public {
        TicketContract.CreateEventInput memory input = _buildEventInput();
        input.eventId = 0;
        vm.prank(owner);
        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.createEvent(input);
    }

    function test_CreateEvent_RevertIf_OrganizerZero() public {
        TicketContract.CreateEventInput memory input = _buildEventInput();
        input.organizer = address(0);
        vm.prank(owner);
        vm.expectRevert(TicketContract.EmptyIssuerWalletAddress.selector);
        ticket.createEvent(input);
    }

    function test_CreateEvent_RevertIf_OrganizerIdOrEventNameEmpty() public {
        TicketContract.CreateEventInput memory noOrgId = _buildEventInput();
        noOrgId.organizerId = 0;
        vm.prank(owner);
        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.createEvent(noOrgId);

        TicketContract.CreateEventInput memory emptyName = _buildEventInput();
        emptyName.eventName = "";
        vm.prank(owner);
        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.createEvent(emptyName);
    }

    function test_CreateEvent_RevertIf_TimestampPassed() public {
        TicketContract.CreateEventInput memory inputNow = _buildEventInput();
        inputNow.eventTimestamp = uint64(block.timestamp);
        vm.prank(owner);
        vm.expectRevert(TicketContract.EventAlreadyPassed.selector);
        ticket.createEvent(inputNow);

        TicketContract.CreateEventInput memory inputPast = _buildEventInput();
        inputPast.eventTimestamp = uint64(block.timestamp - 1);
        vm.prank(owner);
        vm.expectRevert(TicketContract.EventAlreadyPassed.selector);
        ticket.createEvent(inputPast);
    }

    function test_CreateEvent_RevertIf_MaxPerWalletZero() public {
        TicketContract.CreateEventInput memory input = _buildEventInput();
        input.maxPerWallet = 0;
        vm.prank(owner);
        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.createEvent(input);
    }

    function test_CreateEvent_RevertIf_EventAlreadyExists() public {
        TicketContract.CreateEventInput memory input = _buildEventInput();
        vm.startPrank(owner);
        ticket.createEvent(input);

        vm.expectRevert(abi.encodeWithSelector(TicketContract.EventAlreadyExists.selector, EVENT_ID));
        ticket.createEvent(input);
        vm.stopPrank();
    }

    // =========================================================================
    // 3. addCategory & preMint Tests
    // =========================================================================

    function test_AddCategory_Success() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());

        vm.expectEmit(true, true, false, true, address(ticket));
        emit CategoryCreated(EVENT_ID, CATEGORY_ID, PRICE, QUOTA);

        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        vm.stopPrank();

        TicketContract.TicketCategory memory cat = ticket.getCategory(EVENT_ID, CATEGORY_ID);
        assertTrue(cat.exists);
        assertEq(cat.price, PRICE);
        assertEq(cat.quota, QUOTA);
        assertEq(cat.preMinted, 0);
        assertEq(cat.sold, 0);
        assertEq(cat.name, "VIP");
    }

    function test_AddCategory_RevertIf_NotOwner() public {
        vm.prank(owner);
        ticket.createEvent(_buildEventInput());

        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
    }

    function test_AddCategory_RevertIf_EventNotFound() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(TicketContract.EventNotFound.selector, 999));
        ticket.addCategory(999, CATEGORY_ID, "VIP", PRICE, QUOTA);
    }

    function test_AddCategory_RevertIf_CategoryIdZero() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());

        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.addCategory(EVENT_ID, 0, "VIP", PRICE, QUOTA);
        vm.stopPrank();
    }

    function test_AddCategory_RevertIf_EmptyCategoryName() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());

        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "", PRICE, QUOTA);
        vm.stopPrank();
    }

    function test_AddCategory_RevertIf_PriceZero() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());

        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", 0, QUOTA);
        vm.stopPrank();
    }

    function test_AddCategory_RevertIf_QuotaZero() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());

        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, 0);
        vm.stopPrank();
    }

    function test_AddCategory_RevertIf_CategoryAlreadyExists() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);

        vm.expectRevert(abi.encodeWithSelector(TicketContract.CategoryAlreadyExist.selector, EVENT_ID, CATEGORY_ID));
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        vm.stopPrank();
    }

    function test_PreMint_BatchUpToQuota_AndRevertWhenExceedingQuota() public {
        uint32 smallQuota = 10;
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, smallQuota);
        vm.stopPrank();

        vm.expectEmit(true, true, false, true, address(ticket));
        emit TicketsPreMinted(EVENT_ID, CATEGORY_ID, 6, 6);
        uint256[] memory batch1 = _preMintAndCollectIds(EVENT_ID, CATEGORY_ID, 6);

        assertEq(ticket.getCategory(EVENT_ID, CATEGORY_ID).preMinted, 6);
        assertEq(ticket.getCategory(EVENT_ID, CATEGORY_ID).sold, 0);

        vm.expectEmit(true, true, false, true, address(ticket));
        emit TicketsPreMinted(EVENT_ID, CATEGORY_ID, 4, 10);
        uint256[] memory batch2 = _preMintAndCollectIds(EVENT_ID, CATEGORY_ID, 4);

        TicketContract.TicketCategory memory cat = ticket.getCategory(EVENT_ID, CATEGORY_ID);
        assertEq(cat.preMinted, 10);
        assertEq(cat.sold, 0);
        assertEq(ticket.balanceOf(owner), 10);
        assertEq(ticket.getWalletPurchases(EVENT_ID, owner), 0);

        for (uint256 i = 0; i < batch1.length; i++) {
            assertEq(ticket.ownerOf(batch1[i]), owner);
            TicketContract.TicketInfo memory tInfo = ticket.getTicket(batch1[i]);
            assertEq(tInfo.purchasedAt, 0);
            assertEq(tInfo.owner, owner);
        }
        for (uint256 i = 0; i < batch2.length; i++) {
            assertEq(ticket.ownerOf(batch2[i]), owner);
            assertEq(ticket.getTicket(batch2[i]).purchasedAt, 0);
        }

        vm.prank(owner);
        vm.expectRevert(TicketContract.QuotaExceeded.selector);
        ticket.preMint(EVENT_ID, CATEGORY_ID, 1);
    }

    function test_PreMint_RevertGuards() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        vm.stopPrank();

        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        ticket.preMint(EVENT_ID, CATEGORY_ID, 1);

        vm.startPrank(owner);
        vm.expectRevert(abi.encodeWithSelector(TicketContract.EventNotFound.selector, 999));
        ticket.preMint(999, CATEGORY_ID, 1);

        vm.expectRevert(abi.encodeWithSelector(TicketContract.CategoryNotFound.selector, EVENT_ID, 999));
        ticket.preMint(EVENT_ID, 999, 1);

        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.preMint(EVENT_ID, CATEGORY_ID, 0);

        vm.expectRevert(TicketContract.QuotaExceeded.selector);
        ticket.preMint(EVENT_ID, CATEGORY_ID, type(uint32).max);
        vm.stopPrank();
    }

    function test_PreMint_Batch50_Succeeds() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        uint256 gasBefore = gasleft();
        ticket.preMint(EVENT_ID, CATEGORY_ID, 50);
        uint256 gasUsed = gasBefore - gasleft();
        vm.stopPrank();

        assertEq(ticket.getCategory(EVENT_ID, CATEGORY_ID).preMinted, 50);
        assertLt(gasUsed, 10_000_000);
    }

    // =========================================================================
    // 4. setSalesOpen Tests
    // =========================================================================

    function test_SetSalesOpen_Success_ByOwner() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());

        // Owner menutup penjualan
        ticket.setSalesOpen(EVENT_ID, false);

        // Owner membuka kembali penjualan
        ticket.setSalesOpen(EVENT_ID, true);
        vm.stopPrank();
    }

    function test_SetSalesOpen_Success_ByOrganizer() public {
        vm.prank(owner);
        ticket.createEvent(_buildEventInput());

        // Organizer menutup penjualan
        vm.prank(organizer);
        ticket.setSalesOpen(EVENT_ID, false);

        // Organizer membuka kembali penjualan
        vm.prank(organizer);
        ticket.setSalesOpen(EVENT_ID, true);
    }

    function test_SetSalesOpen_RevertIf_EventNotFound() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(TicketContract.EventNotFound.selector, 999));
        ticket.setSalesOpen(999, false);
    }

    function test_SetSalesOpen_RevertIf_NotAuthorized() public {
        vm.prank(owner);
        ticket.createEvent(_buildEventInput());

        // Pihak asing (stranger) mencoba mengubah status penjualan
        vm.prank(stranger);
        vm.expectRevert(TicketContract.NotAuthorized.selector);
        ticket.setSalesOpen(EVENT_ID, false);
    }

    // =========================================================================
    // 5. setMarketplace Tests
    // =========================================================================

    function test_SetMarketplace_Success() public {
        vm.prank(owner);
        ticket.setMarketplace(marketplace);
        assertEq(ticket.marketplaceAddress(), marketplace);
    }

    function test_SetMarketplace_RevertIf_NotOwner() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        ticket.setMarketplace(marketplace);
    }

    function test_SetMarketplace_RevertIf_ZeroAddress() public {
        vm.prank(owner);
        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.setMarketplace(address(0));
    }

    // =========================================================================
    // 6. setSystemSigner Tests
    // =========================================================================

    function test_SetSystemSigner_Success() public {
        vm.prank(owner);
        ticket.setSystemSigner(signer);
        assertEq(ticket.systemSigner(), signer);
    }

    function test_SetSystemSigner_RevertIf_NotOwner() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        ticket.setSystemSigner(signer);
    }

    function test_SetSystemSigner_RevertIf_ZeroAddress() public {
        vm.prank(owner);
        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.setSystemSigner(address(0));
    }

    // =========================================================================
    // 7. EIP-712 mintTicket, Treasury Custody & getTicket Tests
    // =========================================================================

    function _getEIP712Digest(address to, uint256 eventId, uint256 categoryId, uint256 nonce) internal view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(ticket.MINT_TYPEHASH(), to, eventId, categoryId, nonce)
        );
        bytes32 domainSeparator = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes("NFTix")),
                keccak256(bytes("1")),
                block.chainid,
                address(ticket)
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator, structHash));
    }

    function _signMint(uint256 pk, address to, uint256 eventId, uint256 categoryId, uint256 nonce) internal view returns (bytes memory) {
        bytes32 digest = _getEIP712Digest(to, eventId, categoryId, nonce);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _setupEventAndCategory() internal {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        ticket.preMint(EVENT_ID, CATEGORY_ID, 10);
        ticket.setSystemSigner(signer);
        vm.stopPrank();
    }

    function test_MintTicket_Success_WithEIP712Signature_AndFullGetTicket() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        ticket.setSystemSigner(signer);
        vm.stopPrank();

        uint256[] memory preMintedIds = _preMintAndCollectIds(EVENT_ID, CATEGORY_ID, 2);
        uint256 firstPreMintedId = preMintedIds[0];

        // Cek getTicket saat masih di treasury (owner)
        TicketContract.TicketInfo memory treasuryInfo = ticket.getTicket(firstPreMintedId);
        assertEq(treasuryInfo.tokenId, firstPreMintedId);
        assertEq(treasuryInfo.eventId, EVENT_ID);
        assertEq(treasuryInfo.categoryId, CATEGORY_ID);
        assertEq(treasuryInfo.eventName, "Soundfest Jakarta 2027");
        assertEq(treasuryInfo.categoryName, "VIP");
        assertEq(treasuryInfo.organizerName, "Soundfest Organizer");
        assertEq(treasuryInfo.eventURI, "ipfs://QmTestEvent");
        assertEq(treasuryInfo.owner, owner);
        assertEq(treasuryInfo.ownerIdentityHash, bytes32(0));
        assertEq(treasuryInfo.originalPrice, PRICE);
        assertFalse(treasuryInfo.used);
        assertEq(treasuryInfo.purchasedAt, 0);

        // Daftarkan identitas NIK pembeli dan beli tiket
        bytes32 nikHash = keccak256(abi.encodePacked("3578012345670001"));
        vm.prank(owner);
        ticket.registerIdentity(buyer, nikHash);

        vm.warp(1_000_500);
        uint256 nonce = 12345;
        bytes memory signature = _signMint(signerPrivateKey, buyer, EVENT_ID, CATEGORY_ID, nonce);
        uint256 tokenId = ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, nonce, signature);

        // tokenId acak 9 digit (100.000.000 - 999.999.999) sesuai urutan FIFO preMint
        assertEq(tokenId, firstPreMintedId);
        assertGe(tokenId, 100_000_000);
        assertLt(tokenId, 1_000_000_000);
        assertEq(ticket.ownerOf(tokenId), buyer);
        assertEq(ticket.tokenURI(tokenId), "ipfs://QmTestEvent");
        assertTrue(ticket.isNonceUsed(nonce));
        assertEq(ticket.getWalletPurchases(EVENT_ID, buyer), 1);
        assertEq(ticket.getCategory(EVENT_ID, CATEGORY_ID).sold, 1);

        TicketContract.TicketInfo memory info = ticket.getTicket(tokenId);
        assertEq(info.tokenId, tokenId);
        assertEq(info.eventId, EVENT_ID);
        assertEq(info.categoryId, CATEGORY_ID);
        assertEq(info.eventName, "Soundfest Jakarta 2027");
        assertEq(info.categoryName, "VIP");
        assertEq(info.organizerName, "Soundfest Organizer");
        assertEq(info.eventURI, "ipfs://QmTestEvent");
        assertEq(info.owner, buyer);
        assertEq(info.ownerIdentityHash, nikHash);
        assertEq(info.originalPrice, PRICE);
        assertFalse(info.used);
        assertEq(info.purchasedAt, 1_000_500);
    }

    function test_MintTicket_RevertIf_ZeroPreMinted() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        ticket.setSystemSigner(signer);
        vm.stopPrank();

        bytes memory sig = _signMint(signerPrivateKey, buyer, EVENT_ID, CATEGORY_ID, 1);
        vm.expectRevert(TicketContract.QuotaExceeded.selector);
        ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, 1, sig);
    }

    function test_MintTicket_RevertIf_AllPreMintedSold() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        ticket.preMint(EVENT_ID, CATEGORY_ID, 2);
        ticket.setSystemSigner(signer);
        vm.stopPrank();

        address buyer2 = makeAddr("buyer2");
        address buyer3 = makeAddr("buyer3");

        ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, 1, _signMint(signerPrivateKey, buyer, EVENT_ID, CATEGORY_ID, 1));
        ticket.mintTicket(buyer2, EVENT_ID, CATEGORY_ID, 2, _signMint(signerPrivateKey, buyer2, EVENT_ID, CATEGORY_ID, 2));

        bytes memory sig3 = _signMint(signerPrivateKey, buyer3, EVENT_ID, CATEGORY_ID, 3);
        vm.expectRevert(TicketContract.QuotaExceeded.selector);
        ticket.mintTicket(buyer3, EVENT_ID, CATEGORY_ID, 3, sig3);
    }

    function test_TreasuryDirectTransfer_RevertsTransferNotAllowed() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        vm.stopPrank();

        uint256[] memory ids = _preMintAndCollectIds(EVENT_ID, CATEGORY_ID, 1);

        vm.prank(owner);
        vm.expectRevert(TicketContract.TransferNotAllowed.selector);
        ticket.transferFrom(owner, buyer, ids[0]);
    }

    function test_TreasuryResaleViaMarketplace_RevertsTransferNotAllowed() public {
        address relayer = makeAddr("relayer");
        vm.startPrank(owner);
        MarketplaceContract market = new MarketplaceContract(address(ticket), relayer);
        ticket.setMarketplace(address(market));
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        vm.stopPrank();

        uint256[] memory ids = _preMintAndCollectIds(EVENT_ID, CATEGORY_ID, 1);

        vm.startPrank(relayer);
        market.listTicket(ids[0], owner);
        vm.expectRevert(TicketContract.TransferNotAllowed.selector);
        market.executeResale(ids[0], buyer);
        vm.stopPrank();
    }

    function test_MintTicket_RevertIf_RecipientIsTreasuryOwner() public {
        _setupEventAndCategory();
        bytes memory sig = _signMint(signerPrivateKey, owner, EVENT_ID, CATEGORY_ID, 1);
        vm.expectRevert(TicketContract.TransferNotAllowed.selector);
        ticket.mintTicket(owner, EVENT_ID, CATEGORY_ID, 1, sig);
    }

    function test_MintTicket_RevertIf_InvalidSignature() public {
        _setupEventAndCategory();
        uint256 nonce = 12345;
        uint256 fakePrivateKey = 0xBAD;
        bytes memory badSignature = _signMint(fakePrivateKey, buyer, EVENT_ID, CATEGORY_ID, nonce);

        vm.expectRevert(TicketContract.InvalidSignature.selector);
        ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, nonce, badSignature);
    }

    function test_MintTicket_RevertIf_ReplayNonce() public {
        _setupEventAndCategory();
        uint256 nonce = 999;
        bytes memory signature = _signMint(signerPrivateKey, buyer, EVENT_ID, CATEGORY_ID, nonce);

        // Mint pertama berhasil
        ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, nonce, signature);

        // Mint kedua dengan nonce yang sama wajib revert NonceAlreadyUsed
        vm.expectRevert(abi.encodeWithSelector(TicketContract.NonceAlreadyUsed.selector, nonce));
        ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, nonce, signature);
    }

    function test_MintTicket_RevertIf_SystemSignerNotSet() public {
        vm.startPrank(owner);
        ticket.createEvent(_buildEventInput());
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, QUOTA);
        ticket.preMint(EVENT_ID, CATEGORY_ID, 1);
        vm.stopPrank();

        uint256 nonce = 1;
        bytes memory signature = _signMint(signerPrivateKey, buyer, EVENT_ID, CATEGORY_ID, nonce);

        vm.expectRevert(TicketContract.SystemSignerNotSet.selector);
        ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, nonce, signature);
    }

    function test_MintTicket_RevertIf_MaxPerWalletExceeded() public {
        _setupEventAndCategory();

        // Mint sebanyak MAX_PER_WALLET (4 tiket)
        for (uint256 i = 1; i <= MAX_PER_WALLET; i++) {
            bytes memory sig = _signMint(signerPrivateKey, buyer, EVENT_ID, CATEGORY_ID, i);
            ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, i, sig);
        }

        // Tiket ke-5 wajib gagal MaxPerWalletExceeded
        uint256 overNonce = 5;
        bytes memory sigOver = _signMint(signerPrivateKey, buyer, EVENT_ID, CATEGORY_ID, overNonce);
        vm.expectRevert(TicketContract.MaxPerWalletExceeded.selector);
        ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, overNonce, sigOver);
    }

    // =========================================================================
    // 8. markUsed Tests
    // =========================================================================

    function test_MarkUsed_Success_AndSetsUsedTrue() public {
        _setupEventAndCategory();
        uint256 tokenId = ticket.mintTicket(
            buyer,
            EVENT_ID,
            CATEGORY_ID,
            777,
            _signMint(signerPrivateKey, buyer, EVENT_ID, CATEGORY_ID, 777)
        );

        vm.prank(stranger);
        vm.expectRevert(TicketContract.NotAuthorized.selector);
        ticket.markUsed(tokenId);

        vm.prank(organizer);
        vm.expectEmit(true, true, false, true, address(ticket));
        emit TicketUsed(tokenId, organizer, uint64(block.timestamp));
        ticket.markUsed(tokenId);

        assertTrue(ticket.getTicket(tokenId).used);

        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(TicketContract.TicketAlreadyUsed.selector, tokenId));
        ticket.markUsed(tokenId);
    }

    // =========================================================================
    // 9. Identity & KYC Tests (UU PDP Compliance)
    // =========================================================================

    function test_RegisterIdentity_Success() public {
        bytes32 nikHash = keccak256(abi.encodePacked("3578012345670001"));

        vm.prank(owner);
        ticket.registerIdentity(buyer, nikHash);

        assertEq(ticket.getUserIdentity(buyer), nikHash);
    }

    function test_RegisterIdentity_RevertIf_NotOwner() public {
        bytes32 nikHash = keccak256(abi.encodePacked("3578012345670001"));

        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(
                Ownable.OwnableUnauthorizedAccount.selector,
                stranger
            )
        );
        ticket.registerIdentity(buyer, nikHash);
    }

    function test_RegisterIdentity_RevertIf_ZeroAddressOrHash() public {
        bytes32 nikHash = keccak256(abi.encodePacked("3578012345670001"));

        vm.startPrank(owner);
        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.registerIdentity(address(0), nikHash);

        vm.expectRevert(TicketContract.ForbiddenZero.selector);
        ticket.registerIdentity(buyer, bytes32(0));
        vm.stopPrank();
    }

    // =========================================================================
    // 10. getEvent, getCategory & setSaleStartTime Tests
    // =========================================================================

    function test_GetEvent_RevertIf_EventNotFound() public {
        vm.expectRevert(abi.encodeWithSelector(TicketContract.EventNotFound.selector, 999));
        ticket.getEvent(999);
    }

    function test_GetCategory_RevertIf_NotFound() public {
        vm.expectRevert(abi.encodeWithSelector(TicketContract.CategoryNotFound.selector, 999, CATEGORY_ID));
        ticket.getCategory(999, CATEGORY_ID);

        vm.prank(owner);
        ticket.createEvent(_buildEventInput());

        vm.expectRevert(abi.encodeWithSelector(TicketContract.CategoryNotFound.selector, EVENT_ID, 999));
        ticket.getCategory(EVENT_ID, 999);
    }

    function test_SetSaleStartTime_Success_ByOrganizerAndOwner() public {
        vm.prank(owner);
        ticket.createEvent(_buildEventInput());

        uint64 firstStart = uint64(block.timestamp + 1 days);
        vm.prank(organizer);
        vm.expectEmit(true, false, false, true, address(ticket));
        emit TicketContract.SaleStartTimeSet(EVENT_ID, firstStart);
        ticket.setSaleStartTime(EVENT_ID, firstStart);
        assertEq(ticket.getEvent(EVENT_ID).saleStartTime, firstStart);

        uint64 secondStart = uint64(block.timestamp + 2 days);
        vm.prank(owner);
        vm.expectEmit(true, false, false, true, address(ticket));
        emit TicketContract.SaleStartTimeSet(EVENT_ID, secondStart);
        ticket.setSaleStartTime(EVENT_ID, secondStart);
        assertEq(ticket.getEvent(EVENT_ID).saleStartTime, secondStart);
    }

    function test_SetSaleStartTime_RevertGuards() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(TicketContract.EventNotFound.selector, 999));
        ticket.setSaleStartTime(999, uint64(block.timestamp + 1 days));

        vm.prank(owner);
        ticket.createEvent(_buildEventInput());

        vm.prank(stranger);
        vm.expectRevert(TicketContract.NotAuthorized.selector);
        ticket.setSaleStartTime(EVENT_ID, uint64(block.timestamp + 1 days));

        vm.startPrank(owner);
        vm.expectRevert(TicketContract.InvalidSaleStartTime.selector);
        ticket.setSaleStartTime(EVENT_ID, eventTimestamp);

        vm.expectRevert(TicketContract.InvalidSaleStartTime.selector);
        ticket.setSaleStartTime(EVENT_ID, eventTimestamp + 1);
        vm.stopPrank();
    }

    function test_MintTicket_SaleStartTimeWindow() public {
        _setupEventAndCategory();
        uint64 saleStart = uint64(block.timestamp + 1 days);

        vm.prank(owner);
        ticket.setSaleStartTime(EVENT_ID, saleStart);

        bytes memory sigBefore = _signMint(signerPrivateKey, buyer, EVENT_ID, CATEGORY_ID, 101);
        vm.expectRevert(abi.encodeWithSelector(TicketContract.SalesNotStarted.selector, saleStart));
        ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, 101, sigBefore);

        vm.warp(saleStart);
        uint256 tokenId = ticket.mintTicket(buyer, EVENT_ID, CATEGORY_ID, 101, sigBefore);
        assertEq(ticket.ownerOf(tokenId), buyer);
    }

    // =========================================================================
    // 11. Functional Full-Lifecycle Test
    // =========================================================================

    function test_Functional_FullLifecycle_CreatePreMintBuyResaleAndGateCheck() public {
        address relayer = makeAddr("relayer");
        address buyer1 = makeAddr("buyer1");
        address buyer2 = makeAddr("buyer2");
        uint64 saleStart = uint64(block.timestamp + 1 days);

        vm.startPrank(owner);
        MarketplaceContract market = new MarketplaceContract(address(ticket), relayer);
        ticket.setMarketplace(address(market));
        ticket.setSystemSigner(signer);

        ticket.createEvent(_buildEventInput());
        ticket.setSaleStartTime(EVENT_ID, saleStart);
        ticket.addCategory(EVENT_ID, CATEGORY_ID, "VIP", PRICE, 5);
        vm.stopPrank();

        uint256 firstPreMintedId;
        {
            uint256[] memory batch1 = _preMintAndCollectIds(EVENT_ID, CATEGORY_ID, 3);
            uint256[] memory batch2 = _preMintAndCollectIds(EVENT_ID, CATEGORY_ID, 2);
            assertEq(batch1.length, 3);
            assertEq(batch2.length, 2);
            assertEq(ticket.getCategory(EVENT_ID, CATEGORY_ID).preMinted, 5);
            firstPreMintedId = batch1[0];
        }

        vm.warp(saleStart);

        bytes32 nik1 = keccak256(abi.encodePacked("3578012345670001"));
        bytes32 nik2 = keccak256(abi.encodePacked("3578012345670002"));
        vm.startPrank(owner);
        ticket.registerIdentity(buyer1, nik1);
        ticket.registerIdentity(buyer2, nik2);
        vm.stopPrank();

        uint256 tokenId = ticket.mintTicket(
            buyer1,
            EVENT_ID,
            CATEGORY_ID,
            1,
            _signMint(signerPrivateKey, buyer1, EVENT_ID, CATEGORY_ID, 1)
        );
        assertEq(tokenId, firstPreMintedId);
        assertEq(ticket.ownerOf(tokenId), buyer1);

        {
            TicketContract.TicketInfo memory afterMint = ticket.getTicket(tokenId);
            assertEq(afterMint.ownerIdentityHash, nik1);
            assertEq(afterMint.purchasedAt, saleStart);
            assertEq(ticket.getCategory(EVENT_ID, CATEGORY_ID).sold, 1);
        }

        uint64 resaleTime = saleStart + 1 hours;
        vm.warp(resaleTime);
        vm.startPrank(relayer);
        market.listTicket(tokenId, buyer1);
        market.executeResale(tokenId, buyer2);
        vm.stopPrank();

        assertEq(ticket.ownerOf(tokenId), buyer2);
        TicketContract.TicketInfo memory afterResale = ticket.getTicket(tokenId);
        assertEq(afterResale.ownerIdentityHash, nik2);
        assertEq(afterResale.purchasedAt, resaleTime);
        assertEq(ticket.getWalletPurchases(EVENT_ID, buyer1), 0);
        assertEq(ticket.getWalletPurchases(EVENT_ID, buyer2), 1);

        vm.prank(organizer);
        ticket.markUsed(tokenId);
        assertTrue(ticket.getTicket(tokenId).used);
    }
}
