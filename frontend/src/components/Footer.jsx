import Logo from './Logo';
import Arrow from './Arrow';

function Footer() {
  return (
    <footer>
      <div className="container footer-top">
        <div>
          <Logo />
          <p>
            Building a stronger engineering community through code, collaboration and curiosity.
          </p>
        </div>
        <div className="footer-links">
          <div>
            <small>EXPLORE</small>
            <a href="#about">About</a>
            <a href="#events">Events</a>
            <a href="/gallery">Gallery</a>
            <a href="/join">Join IET</a>
          </div>
          <div>
            <small>CONNECT</small>
            <a href="https://github.com/ietbitmesra" target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
            <a
              href="https://www.linkedin.com/company/iet-on-campus-bit-mesra/posts/"
              target="_blank"
              rel="noopener noreferrer"
            >
              LinkedIn
            </a>
            <a
              href="https://www.instagram.com/ietbitmesra/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Instagram
            </a>
          </div>
        </div>
      </div>
      <div className="container footer-bottom">
        <span>© 2026 IET Club</span>
        <span>
          Built by the IET Developer Team <Arrow />
        </span>
      </div>
    </footer>
  );
}

export default Footer;
