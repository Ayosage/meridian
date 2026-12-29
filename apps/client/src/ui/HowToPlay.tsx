const STEPS = [
  'Roll the dice. Settlements beside that number collect goods.',
  'Build roads, settlements and cities.',
  'Trade for what you are missing.',
  'On a seven, move the robber.',
]

/** The same four lines as the game's page on brandon.party. */
export const HowToPlay = () => (
  <section className="wr-how" aria-labelledby="how-title">
    <h2 id="how-title">How to play</h2>
    <ul>{STEPS.map((step) => <li key={step}>{step}</li>)}</ul>
  </section>
)
