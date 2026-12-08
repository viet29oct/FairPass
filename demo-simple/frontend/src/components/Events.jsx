import { useWallet } from "../wallet.jsx";
import { eth, date, loadEvents, loadTickets } from "../lib.js";
import { Empty, Stat, useChainData, useTx } from "../ui.jsx";

export default function Events() {
  const { contract, address } = useWallet();
  const { run, busy } = useTx();
  const { data, error } = useChainData(async () => {
    const [events, tickets] = await Promise.all([loadEvents(), loadTickets()]);
    return { events, tickets };
  }, { events: [], tickets: [] });

  if (error) return <Empty>Không đọc được blockchain: {error}. Đã chạy <code>npx hardhat node</code> và deploy chưa?</Empty>;
  if (!data.events.length) return <Empty>Chưa có sự kiện nào. Vào tab “Ban tổ chức” để tạo.</Empty>;

  return (
    <section className="grid gap-4 md:grid-cols-2">
      {data.events.map((e) => {
        const mine = data.tickets.filter((t) => t.eventId === e.id && t.owner === address).length;
        const soldOut = e.sold >= e.supply;
        const started = e.startTime * 1000 <= Date.now();
        return (
          <article key={e.id} className="card flex flex-col gap-4">
            <div>
              <div className="text-xs font-mono text-muted-fg">Sự kiện #{e.id}</div>
              <h2 className="text-lg font-semibold">{e.name}</h2>
              <p className="text-sm text-muted-fg">{e.venue} · {date(e.startTime)}</p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Giá vé" value={eth(e.price)} />
              <Stat label="Đã bán" value={`${e.sold}/${e.supply}`} />
              <Stat label="Tối đa / ví" value={`${mine}/${e.maxPerWallet}`} />
            </div>
            <div className="h-1.5 overflow-hidden rounded bg-muted">
              <div className="h-full bg-primary" style={{ width: `${(e.sold / e.supply) * 100}%` }} />
            </div>
            <button
              className="btn-primary"
              disabled={busy || soldOut || started}
              onClick={() => run(`Mua vé “${e.name}”`, () => contract.buyTicket(e.id, { value: e.price }))}
            >
              {soldOut ? "Hết vé" : started ? "Đã diễn ra" : `Mua vé · ${eth(e.price)}`}
            </button>
          </article>
        );
      })}
    </section>
  );
}
