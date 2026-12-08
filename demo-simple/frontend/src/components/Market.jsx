import { useWallet } from "../wallet.jsx";
import { eth, short, loadEvents, loadTickets } from "../lib.js";
import { Empty, useChainData, useTx } from "../ui.jsx";

export default function Market() {
  const { contract, address } = useWallet();
  const { run, busy } = useTx();
  const { data } = useChainData(async () => {
    const [events, tickets] = await Promise.all([loadEvents(), loadTickets()]);
    return { events, tickets: tickets.filter((t) => t.listed) };
  }, { events: [], tickets: [] });

  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-fg">
        Vé chỉ đổi chủ được qua chợ này. Giá rao bị contract giới hạn ≤ 110% giá gốc, tiền chuyển thẳng cho người bán.
      </p>
      {!data.tickets.length && <Empty>Chưa có vé nào được rao bán.</Empty>}
      <div className="grid gap-4 md:grid-cols-2">
        {data.tickets.map((t) => {
          const e = data.events.find((x) => x.id === t.eventId);
          const isMine = t.owner === address;
          return (
            <article key={t.id} className="card space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-mono text-xs text-muted-fg">Vé #{t.id}</div>
                  <h3 className="font-semibold">{e?.name}</h3>
                  <p className="text-xs text-muted-fg">Người bán {short(t.owner)}</p>
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold text-primary">{eth(t.listPrice)}</div>
                  <div className="text-xs text-muted-fg">giá gốc {eth(t.pricePaid)}</div>
                </div>
              </div>
              <button
                className="btn-primary w-full"
                disabled={busy || isMine}
                onClick={() => run(`Mua lại vé #${t.id}`, () => contract.buyResale(t.id, { value: t.listPrice }))}
              >
                {isMine ? "Vé của bạn" : "Mua lại vé này"}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
