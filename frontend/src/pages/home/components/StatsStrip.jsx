const focusAreas = ['Competitive Programming', 'Web Development', 'Open Source', 'AI & ML'];

function StatsStrip() {
  return (
    <section className="home-stats container" aria-label="About the club">
      <div className="home-stat home-stat-lead">
        <span className="home-stat-label">WHO WE ARE</span>
        <strong>Students Coding Club</strong>
        <ul className="home-stat-tags">
          {focusAreas.map((area) => (
            <li key={area}>{area}</li>
          ))}
        </ul>
      </div>
      <div className="home-stat">
        <span className="home-stat-label">MEMBERS</span>
        <strong>50+</strong>
        <small>Active students building together</small>
      </div>
      <div className="home-stat">
        <span className="home-stat-label">EVENTS</span>
        <strong>7+</strong>
        <small>Contests, workshops and sessions</small>
      </div>
    </section>
  );
}

export default StatsStrip;
