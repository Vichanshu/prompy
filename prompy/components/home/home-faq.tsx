import { HOME_FAQ } from "@/lib/seo/faq";

/** Plain questions and answers under the landing page: real text for people and for search. */
export function HomeFaq() {
  return (
    <section className="section site-shell home-faq" aria-labelledby="home-faq-title">
      <div className="section-heading">
        <div>
          <span className="eyebrow">GOOD TO KNOW</span>
          <h2 id="home-faq-title">
            Questions about Prompy<em>.</em>
          </h2>
          <p>Prompy is a hub for AI prompts and skills. Here is how it works.</p>
        </div>
      </div>
      <dl className="faq-list">
        {HOME_FAQ.map((item) => (
          <div key={item.question}>
            <dt>{item.question}</dt>
            <dd>{item.answer}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
