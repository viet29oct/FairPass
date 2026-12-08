import { formatEther, verifyTypedData } from "ethers";
import { readContract, CONTRACT_ADDRESS, readProvider } from "./wallet.jsx";

/** Thông điệp lỗi tiếng Việt cho custom error của contract */
const ERRORS = {
  InvalidEventData: "Dữ liệu sự kiện không hợp lệ (tên trống, thời gian đã qua hoặc số lượng = 0)",
  EventNotFound: "Sự kiện không tồn tại",
  EventAlreadyStarted: "Sự kiện đã bắt đầu, ngừng bán vé",
  SoldOut: "Đã bán hết vé",
  IncorrectPayment: "Số tiền gửi không đúng giá",
  WalletLimitExceeded: "Chống đầu cơ: ví này đã đạt giới hạn số vé cho sự kiện",
  NotTicketOwner: "Bạn không phải chủ vé này",
  TicketAlreadyUsed: "Vé đã được soát (đã sử dụng)",
  PriceExceedsCap: "Chống đầu cơ: giá bán lại vượt giá trần 110%",
  NotListed: "Vé không còn được rao bán",
  CannotBuyOwnTicket: "Không thể tự mua vé của chính mình",
  TransfersDisabled: "Chống đầu cơ: vé KHÔNG thể chuyển nhượng tự do, chỉ bán lại qua chợ nội bộ",
  InvalidSignature: "Chống vé giả: chữ ký không phải của chủ vé hiện tại",
  QRExpired: "Mã QR đã hết hạn, hãy tạo mã mới",
  QRDeadlineTooFar: "Mã QR có hạn quá 10 phút",
  NothingToWithdraw: "Không có doanh thu để rút",
  OwnableUnauthorizedAccount: "Chỉ Ban tổ chức (owner) được làm thao tác này",
};

export function errorMessage(err) {
  const name = err?.revert?.name || err?.info?.error?.data?.name;
  if (name && ERRORS[name]) return ERRORS[name];
  if (name) return name;
  try {
    const data = err?.data || err?.info?.error?.data;
    const parsed = data && readContract.interface.parseError(data);
    if (parsed && ERRORS[parsed.name]) return ERRORS[parsed.name];
  } catch {
    /* không giải mã được */
  }
  if (err?.code === "ACTION_REJECTED") return "Bạn đã từ chối giao dịch";
  return err?.shortMessage || err?.message || String(err);
}

export const eth = (wei) => `${Number(formatEther(wei)).toLocaleString("vi-VN", { maximumFractionDigits: 6 })} ETH`;
export const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const date = (ts) => new Date(Number(ts) * 1000).toLocaleString("vi-VN");

export async function loadEvents() {
  const total = Number(await readContract.totalEvents());
  const ids = Array.from({ length: total }, (_, i) => i + 1);
  const list = await Promise.all(ids.map(async (id) => ({ id, ...toObj(await readContract.getEventInfo(id)) })));
  return list;
}

/** Duyệt toàn bộ tokenId (demo ít vé nên đủ nhanh; bản đầy đủ dùng backend indexer) */
export async function loadTickets() {
  const next = Number(await readContract.nextTokenId());
  const ids = Array.from({ length: next - 1 }, (_, i) => i + 1);
  return Promise.all(
    ids.map(async (id) => {
      const [owner, t, l] = await Promise.all([readContract.ownerOf(id), readContract.getTicket(id), readContract.listings(id)]);
      return {
        id,
        owner,
        eventId: Number(t.eventId),
        pricePaid: t.pricePaid,
        used: t.used,
        listed: l.seller !== "0x0000000000000000000000000000000000000000",
        listPrice: l.price,
      };
    })
  );
}

const toObj = (e) => ({
  name: e.name,
  venue: e.venue,
  startTime: Number(e.startTime),
  price: e.price,
  supply: Number(e.supply),
  sold: Number(e.sold),
  maxPerWallet: Number(e.maxPerWallet),
});

// ─────────────── EIP-712 soát vé ───────────────

export const CHECKIN_TYPES = { CheckIn: [{ name: "tokenId", type: "uint256" }, { name: "deadline", type: "uint256" }] };

export async function checkInDomain() {
  const { chainId } = await readProvider.getNetwork();
  return { name: "FairPassLite", version: "1", chainId, verifyingContract: CONTRACT_ADDRESS };
}

/** Chủ vé ký → payload nhét vào QR */
export async function createCheckInPayload(signer, tokenId, validSeconds = 300) {
  const block = await readProvider.getBlock("latest");
  const deadline = Math.max(Math.floor(Date.now() / 1000), block.timestamp) + validSeconds;
  const signature = await signer.signTypedData(await checkInDomain(), CHECKIN_TYPES, { tokenId, deadline });
  return JSON.stringify({ tokenId, deadline, signature });
}

/** Ban tổ chức kiểm tra trước (off-chain) ai đã ký payload */
export async function inspectPayload(text) {
  const p = JSON.parse(text);
  if (!p.tokenId || !p.deadline || !p.signature) throw new Error("Mã QR thiếu trường dữ liệu");
  const signer = verifyTypedData(await checkInDomain(), CHECKIN_TYPES, { tokenId: p.tokenId, deadline: p.deadline }, p.signature);
  const owner = await readContract.ownerOf(p.tokenId);
  const t = await readContract.getTicket(p.tokenId);
  return { ...p, signer, owner, used: t.used, eventId: Number(t.eventId) };
}
