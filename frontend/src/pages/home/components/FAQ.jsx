const faqs = [
  {
    q: 'Who can join IET?',
    a: 'IET is open to first- and second-year students at BIT Mesra, from every branch. Whether you study CSE, ECE, Mechanical or Civil, if you are curious about technology and eager to build, you are welcome here.',
  },
  {
    q: 'Do I need prior coding experience?',
    a: 'You do not need to be an expert, but you should be comfortable with the basics of programming, such as variables, loops, conditions and functions. From there, our workshops and senior mentors will help you grow.',
  },
  {
    q: 'How does recruitment work?',
    a: 'We recruit twice a year. The process begins with a DSA round that tests your problem-solving fundamentals, followed by a personal interview with club seniors. Watch our social channels for announcements.',
  },
  {
    q: 'Are there membership fees?',
    a: 'No. Joining and being part of IET is completely free of charge.',
  },
];

function FAQ({ openFaq, setOpenFaq }) {
  return (
    <section className="section container faq section-reveal" id="community">
      <div className="home-heading">
        <span className="kicker">04 / FAQ</span>
        <h2>
          Good questions <em>welcome.</em>
        </h2>
      </div>
      <div className="faq-list">
        {faqs.map(({ q, a }, i) => (
          <div className={'faq-item ' + (openFaq === i ? 'active' : '')} key={q}>
            <button
              onClick={() => setOpenFaq(openFaq === i ? null : i)}
              aria-expanded={openFaq === i}
            >
              <span>0{i + 1}</span>
              {q}
              <b>{openFaq === i ? '−' : '+'}</b>
            </button>
            {openFaq === i && <p>{a}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}

export default FAQ;
