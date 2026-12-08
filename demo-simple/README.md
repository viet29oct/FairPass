# FairPass Lite — Bản demo rút gọn

Bản rút gọn của FairPass (hệ thống bán vé sự kiện bằng NFT) để **demo nhanh**.
Giữ nguyên kiến thức cốt lõi của đề tài, bỏ bớt nghiệp vụ phụ và **không cần backend / PostgreSQL / MetaMask**.

## 1. Giữ lại gì / bỏ đi gì

| Kiến thức cốt lõi (giữ nguyên) | Thể hiện ở đâu |
|---|---|
| Vé = NFT ERC-721, metadata sinh on-chain (`tokenURI` → JSON base64) | `contracts/FairPassLite.sol` – `buyTicket`, `tokenURI` |
| Chống đầu cơ ①: giới hạn số vé mỗi ví | `buyTicket`, `buyResale` → `WalletLimitExceeded` |
| Chống đầu cơ ②: giá trần bán lại 110% | `listForResale` → `PriceExceedsCap` |
| Chống đầu cơ ③: chặn chuyển nhượng tự do, chỉ đổi chủ qua chợ nội bộ | override `_update`, `approve`, `setApprovalForAll` → `TransfersDisabled` |
| Chống vé giả: QR chứa chữ ký **EIP-712** có hạn, contract khôi phục địa chỉ ký bằng **ECDSA** và so với `ownerOf` | `checkInDigest`, `checkIn` |
| An toàn thanh toán: Checks-Effects-Interactions + `ReentrancyGuard`, phân quyền `Ownable` | `buyResale`, `withdraw` |

| Bản đầy đủ có | Bản Lite |
|---|---|
| Nhiều hạng vé (VIP/Thường) | 1 giá vé / sự kiện |
| Admin cấp `ORGANIZER_ROLE`, organizer thêm staff | Ban tổ chức = ví deploy (owner), tự soát vé |
| Huỷ sự kiện + hoàn tiền, escrow tới giờ diễn, pause | Bỏ — owner rút doanh thu bất cứ lúc nào |
| IPFS (Pinata) cho metadata | Metadata sinh on-chain |
| Backend Express + PostgreSQL indexer | Bỏ — frontend đọc thẳng blockchain |
| 9 trang, quét QR bằng webcam | 1 trang 4 tab, soát vé bằng dán mã QR |
| MetaMask bắt buộc | Có sẵn 4 ví demo (tài khoản Hardhat) để đổi vai tức thì; vẫn hỗ trợ MetaMask |

Tech stack giữ nguyên: **Solidity 0.8.24 + OpenZeppelin 5 + Hardhat**, **React 19 + Vite + Tailwind 4 + ethers v6**.

## 2. Cấu trúc

```
demo-simple/
├── contracts/FairPassLite.sol      # Smart contract (~250 dòng)
├── test/FairPassLite.test.js       # 23 test case
├── scripts/deploy.js               # Deploy + ghi address/ABI vào frontend/src/contract.json
├── scripts/seed.js                 # 2 sự kiện mẫu + Khách A mua sẵn 1 vé
└── frontend/src/
    ├── wallet.jsx                  # Kết nối ví (ví demo / MetaMask), provider đọc chain
    ├── lib.js                      # Đọc dữ liệu, ký/kiểm tra EIP-712, dịch lỗi contract
    ├── ui.jsx                      # useTx (gửi giao dịch + thông báo), useChainData
    └── components/                 # Events · MyTickets · Market · Organizer
```

## 3. Chạy (lần đầu ~5 phút)

```bash
# Cài thư viện (một lần)
npm install
cd frontend && npm install && cd ..

# Terminal 1 — blockchain local (để chạy suốt buổi demo)
npx hardhat node

# Terminal 2 — deploy + dữ liệu mẫu, rồi chạy giao diện
npm run setup
cd frontend && npm run dev        # → http://localhost:5174
```

Chạy test contract (không cần node): `npm test` → **23 passing**.

> Tắt Terminal 1 là mất toàn bộ dữ liệu chain → chạy lại `npm run setup`.
> Nếu cổng 8545 đã có node Hardhat khác đang chạy thì không cần mở Terminal 1, `npm run setup` sẽ deploy lên node đó.

## 4. Kịch bản demo (~7 phút)

Đổi vai bằng ô chọn ví góc trên phải: **Ban tổ chức (#0)**, **Khách A (#1)**, **Khách B (#2)**, **Khách C (#3)**.

| # | Vai | Thao tác | Ý nghĩa cần nói |
|---|---|---|---|
| 1 | Ban tổ chức | Tab *Ban tổ chức* → tạo 1 sự kiện mới | Chỉ owner tạo được (`onlyOwner`). Đổi sang Khách thử tạo → bị contract từ chối |
| 2 | Khách A | Tab *Sự kiện* → Mua vé (đã có sẵn vé #1, mua thêm 1) → mua lần 3 | NFT được mint; lần 3 bị chặn **giới hạn vé/ví** |
| 3 | Khách A | Tab *Vé của tôi* → *Xem metadata NFT* | `tokenURI` sinh JSON on-chain |
| 4 | Khách A | *Chuyển cho bạn* → dán địa chỉ bất kỳ | `transferFrom` bị chặn → không lách giá trần qua sàn ngoài |
| 5 | Khách A | *Tạo QR soát vé* → *Sao chép mã* (giữ lại mã này) | Ký EIP-712 off-chain, không tốn gas, có hạn 5 phút |
| 6 | Khách A | *Bán lại* giá 0.06 → bị từ chối; sửa 0.055 → thành công | **Giá trần 110%** do contract kiểm tra, không phải giao diện |
| 7 | Khách B | Tab *Chợ bán lại* → Mua lại vé | NFT đổi chủ, tiền chuyển thẳng cho Khách A |
| 8 | Ban tổ chức | Tab *Ban tổ chức* → dán **mã QR cũ của A** → Xác nhận | **Vé giả/vé đã bán**: người ký ≠ chủ hiện tại → `InvalidSignature` |
| 9 | Khách B → Ban tổ chức | B tạo QR mới, sao chép → Ban tổ chức dán → Xác nhận | ✓ MỜI VÀO — ghi nhận on-chain |
| 10 | Ban tổ chức | Dán lại đúng mã đó | Phát hiện vé đã sử dụng (`TicketAlreadyUsed`) |
| 11 | Ban tổ chức | *Rút tiền* | Doanh thu sơ cấp nằm trong contract tới khi owner rút |

Toàn bộ kịch bản trên đã được chạy tự động bằng Playwright và đều cho kết quả đúng như bảng.
