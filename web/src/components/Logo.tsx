export function Logo({ small = false }: { small?: boolean }) {
  return <div className={`logo ${small ? "logo--small" : ""}`} aria-label="斗地主">
    <div className="logo__cards" aria-hidden="true"><span className="logo__card logo__card--a">A<span>♠</span></span><span className="logo__card logo__card--k">K<span>♥</span></span><span className="logo__card logo__card--q">Q<span>♣</span></span></div>
    <div className="logo__copy"><strong>斗地主</strong>{!small && <small>好友实时对战</small>}</div>
  </div>;
}
