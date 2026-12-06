const words = ['BUILD', 'COMPETE', 'LEARN', 'COLLABORATE', 'SHIP'];
const repeats = 4;

function TickerGroup({ hidden = false }) {
  return (
    <div aria-hidden={hidden || undefined}>
      {Array.from({ length: repeats }).map((_, round) =>
        words.map((word) => (
          <span key={`${round}-${word}`}>
            {word} <i>✦</i>
          </span>
        )),
      )}
    </div>
  );
}

function Ticker() {
  return (
    <div className="ticker" aria-label="IET values">
      <TickerGroup />
      <TickerGroup hidden />
    </div>
  );
}

export default Ticker;
