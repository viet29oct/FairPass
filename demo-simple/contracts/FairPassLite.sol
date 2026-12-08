// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/Base64.sol";
import "@openzeppelin/contracts/utils/Strings.sol";

/**
 * @title  FairPassLite — bản demo rút gọn của hệ thống bán vé sự kiện NFT
 * @notice Giữ nguyên 3 ý tưởng cốt lõi của đề tài, bỏ bớt nghiệp vụ phụ:
 *
 *   (1) Vé = NFT ERC-721: mỗi vé là duy nhất, quyền sở hữu kiểm chứng on-chain.
 *   (2) Chống đầu cơ:
 *         - Giới hạn số vé mỗi ví.
 *         - Giá trần bán lại = giá gốc × 110%.
 *         - Chặn chuyển nhượng tự do: vé chỉ đổi chủ qua chợ bán lại nội bộ.
 *   (3) Chống vé giả: chủ vé ký thông điệp EIP-712 (hiện dưới dạng QR),
 *       contract khôi phục địa chỉ ký bằng ECDSA và so với ownerOf(tokenId).
 *
 *  Đã lược bỏ so với bản đầy đủ: nhiều hạng vé, phân quyền organizer/staff,
 *  huỷ sự kiện + hoàn tiền, escrow theo thời gian, pause, IPFS, backend indexer.
 *  Ban tổ chức = ví deploy contract (owner).
 */
contract FairPassLite is ERC721, Ownable, ReentrancyGuard, EIP712 {
    using Strings for uint256;

    // ───────────────────────────── Hằng số ─────────────────────────────

    /// @notice Giá bán lại tối đa = 110% giá gốc
    uint256 public constant RESALE_CAP_PERCENT = 110;

    /// @notice Mã QR soát vé chỉ có hiệu lực tối đa 10 phút
    uint256 public constant MAX_QR_VALIDITY = 10 minutes;

    bytes32 public constant CHECKIN_TYPEHASH = keccak256("CheckIn(uint256 tokenId,uint256 deadline)");

    // ───────────────────────────── Dữ liệu ─────────────────────────────

    struct EventInfo {
        string name;
        string venue;
        uint64 startTime;
        uint256 price; // wei
        uint32 supply;
        uint32 sold;
        uint32 maxPerWallet;
    }

    struct Ticket {
        uint256 eventId;
        uint256 pricePaid; // giá gốc — cơ sở tính giá trần
        bool used;
    }

    struct Listing {
        address seller;
        uint256 price;
    }

    uint256 public nextEventId = 1;
    uint256 public nextTokenId = 1;

    mapping(uint256 => EventInfo) private _events;
    mapping(uint256 => Ticket) private _tickets;
    mapping(uint256 => Listing) public listings;

    /// eventId => ví => số vé đang nắm giữ
    mapping(uint256 => mapping(address => uint256)) public ownedPerEvent;

    /// @dev Chỉ bật trong buyResale để cho phép chuyển NFT
    bool private _inMarketTransfer;

    // ───────────────────────────── Sự kiện (log) ─────────────────────────────

    event EventCreated(uint256 indexed eventId, string name, uint256 price, uint32 supply);
    event TicketPurchased(uint256 indexed tokenId, uint256 indexed eventId, address indexed buyer, uint256 price);
    event TicketListed(uint256 indexed tokenId, address indexed seller, uint256 price);
    event ListingCancelled(uint256 indexed tokenId);
    event TicketResold(uint256 indexed tokenId, address indexed seller, address indexed buyer, uint256 price);
    event TicketCheckedIn(uint256 indexed tokenId, address indexed holder);

    // ───────────────────────────── Lỗi ─────────────────────────────

    error InvalidEventData();
    error EventNotFound();
    error EventAlreadyStarted();
    error SoldOut();
    error IncorrectPayment();
    error WalletLimitExceeded();
    error NotTicketOwner();
    error TicketAlreadyUsed();
    error PriceExceedsCap();
    error NotListed();
    error CannotBuyOwnTicket();
    error TransfersDisabled();
    error InvalidSignature();
    error QRExpired();
    error QRDeadlineTooFar();
    error NothingToWithdraw();
    error PaymentFailed();

    constructor() ERC721("FairPass Lite Ticket", "FPL") Ownable(msg.sender) EIP712("FairPassLite", "1") {}

    // ═══════════════════════ 1. BAN TỔ CHỨC TẠO SỰ KIỆN ═══════════════════════

    function createEvent(
        string calldata name,
        string calldata venue,
        uint64 startTime,
        uint256 price,
        uint32 supply,
        uint32 maxPerWallet
    ) external onlyOwner returns (uint256 eventId) {
        if (bytes(name).length == 0 || startTime <= block.timestamp || supply == 0 || maxPerWallet == 0)
            revert InvalidEventData();

        eventId = nextEventId++;
        _events[eventId] = EventInfo(name, venue, startTime, price, supply, 0, maxPerWallet);
        emit EventCreated(eventId, name, price, supply);
    }

    /// @notice Rút toàn bộ tiền bán vé sơ cấp đang nằm trong contract
    function withdraw() external onlyOwner nonReentrant {
        uint256 amount = address(this).balance;
        if (amount == 0) revert NothingToWithdraw();
        _sendValue(msg.sender, amount);
    }

    // ═══════════════════════ 2. MUA VÉ (MINT NFT) ═══════════════════════

    function buyTicket(uint256 eventId) external payable nonReentrant returns (uint256 tokenId) {
        EventInfo storage evt = _getEvent(eventId);
        if (block.timestamp >= evt.startTime) revert EventAlreadyStarted();
        if (evt.sold >= evt.supply) revert SoldOut();
        if (msg.value != evt.price) revert IncorrectPayment();
        if (ownedPerEvent[eventId][msg.sender] + 1 > evt.maxPerWallet) revert WalletLimitExceeded();

        evt.sold += 1;
        tokenId = nextTokenId++;
        _tickets[tokenId] = Ticket(eventId, evt.price, false);
        _safeMint(msg.sender, tokenId); // ownedPerEvent cập nhật trong _update

        emit TicketPurchased(tokenId, eventId, msg.sender, evt.price);
    }

    // ═══════════════════════ 3. CHỢ BÁN LẠI CÓ GIÁ TRẦN ═══════════════════════

    function maxResalePrice(uint256 tokenId) public view returns (uint256) {
        _requireOwned(tokenId);
        return (_tickets[tokenId].pricePaid * RESALE_CAP_PERCENT) / 100;
    }

    function listForResale(uint256 tokenId, uint256 price) external {
        if (ownerOf(tokenId) != msg.sender) revert NotTicketOwner();
        if (_tickets[tokenId].used) revert TicketAlreadyUsed();
        if (price == 0 || price > maxResalePrice(tokenId)) revert PriceExceedsCap();

        listings[tokenId] = Listing(msg.sender, price);
        emit TicketListed(tokenId, msg.sender, price);
    }

    function cancelListing(uint256 tokenId) external {
        if (listings[tokenId].seller != msg.sender) revert NotListed();
        delete listings[tokenId];
        emit ListingCancelled(tokenId);
    }

    /// @notice Mua vé đang rao. Tiền chuyển thẳng cho người bán.
    function buyResale(uint256 tokenId) external payable nonReentrant {
        Listing memory l = listings[tokenId];
        if (l.seller == address(0)) revert NotListed();
        if (l.seller == msg.sender) revert CannotBuyOwnTicket();
        if (msg.value != l.price) revert IncorrectPayment();
        Ticket storage t = _tickets[tokenId];
        if (t.used) revert TicketAlreadyUsed();
        if (ownedPerEvent[t.eventId][msg.sender] + 1 > _events[t.eventId].maxPerWallet)
            revert WalletLimitExceeded();

        // Checks → Effects → Interactions (chống reentrancy)
        delete listings[tokenId];
        _inMarketTransfer = true;
        _transfer(l.seller, msg.sender, tokenId);
        _inMarketTransfer = false;

        _sendValue(l.seller, msg.value);
        emit TicketResold(tokenId, l.seller, msg.sender, msg.value);
    }

    // ═══════════════════════ 4. SOÁT VÉ BẰNG CHỮ KÝ EIP-712 ═══════════════════════

    /// @notice Digest mà chủ vé ký (FE dùng signTypedData)
    function checkInDigest(uint256 tokenId, uint256 deadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(CHECKIN_TYPEHASH, tokenId, deadline)));
    }

    /**
     * @notice Ban tổ chức quét QR (tokenId, deadline, signature) để soát vé.
     *         Chữ ký phải do CHỦ VÉ HIỆN TẠI ký và còn hạn → ảnh chụp QR cũ
     *         hoặc QR của người đã bán vé đều bị từ chối.
     */
    function checkIn(uint256 tokenId, uint256 deadline, bytes calldata signature) external onlyOwner {
        address holder = ownerOf(tokenId);
        Ticket storage t = _tickets[tokenId];
        if (t.used) revert TicketAlreadyUsed();
        if (block.timestamp > deadline) revert QRExpired();
        if (deadline > block.timestamp + MAX_QR_VALIDITY) revert QRDeadlineTooFar();

        (address signer, ECDSA.RecoverError err, ) = ECDSA.tryRecover(checkInDigest(tokenId, deadline), signature);
        if (err != ECDSA.RecoverError.NoError || signer != holder) revert InvalidSignature();

        t.used = true;
        if (listings[tokenId].seller != address(0)) {
            delete listings[tokenId];
            emit ListingCancelled(tokenId);
        }
        emit TicketCheckedIn(tokenId, holder);
    }

    // ═══════════════════════ 5. CHẶN CHUYỂN NHƯỢNG TỰ DO ═══════════════════════

    function approve(address, uint256) public pure override {
        revert TransfersDisabled();
    }

    function setApprovalForAll(address, bool) public pure override {
        revert TransfersDisabled();
    }

    /// @dev Mọi thay đổi chủ sở hữu đều qua đây: chỉ cho phép mint hoặc chuyển trong buyResale.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && !_inMarketTransfer) revert TransfersDisabled();

        from = super._update(to, tokenId, auth);

        uint256 eventId = _tickets[tokenId].eventId;
        if (from != address(0)) ownedPerEvent[eventId][from] -= 1;
        if (to != address(0)) ownedPerEvent[eventId][to] += 1;
        return from;
    }

    // ═══════════════════════ VIEW ═══════════════════════

    function getEventInfo(uint256 eventId) external view returns (EventInfo memory) {
        return _getEvent(eventId);
    }

    function getTicket(uint256 tokenId) external view returns (Ticket memory) {
        _requireOwned(tokenId);
        return _tickets[tokenId];
    }

    function totalEvents() external view returns (uint256) {
        return nextEventId - 1;
    }

    /// @notice Metadata NFT sinh trực tiếp on-chain (JSON base64) — không cần IPFS
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        Ticket storage t = _tickets[tokenId];
        EventInfo storage evt = _events[t.eventId];
        bytes memory json = abi.encodePacked(
            '{"name":"', evt.name, " #", tokenId.toString(),
            '","description":"Ve NFT FairPass Lite","attributes":[',
            '{"trait_type":"Dia diem","value":"', evt.venue, '"},',
            '{"trait_type":"Su kien","value":', t.eventId.toString(), "},",
            '{"trait_type":"Da soat ve","value":', t.used ? "true" : "false", "}]}"
        );
        return string(abi.encodePacked("data:application/json;base64,", Base64.encode(json)));
    }

    // ═══════════════════════ INTERNAL ═══════════════════════

    function _getEvent(uint256 eventId) internal view returns (EventInfo storage evt) {
        if (eventId == 0 || eventId >= nextEventId) revert EventNotFound();
        return _events[eventId];
    }

    function _sendValue(address to, uint256 amount) internal {
        (bool ok, ) = payable(to).call{value: amount}("");
        if (!ok) revert PaymentFailed();
    }
}
