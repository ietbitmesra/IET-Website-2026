export const SITE_CONFIG = {
  name: 'IET BIT Mesra',
  fullTitle: 'IET BIT Mesra — Build. Compete. Ship.',
  description:
    'IET Student Chapter at BIT Mesra — an engineering community for competitive programming, software development, workshops, hackathons, and technical events.',
  url: 'https://www.ietbitmesra.com',
  locale: 'en_IN',
  ogImage: '/og-image.png',
  logo: '/favicon-512x512.png',
  keywords: [
    'IET BIT Mesra',
    'IET Student Chapter',
    'BIT Mesra',
    'Institution of Engineering and Technology',
    'competitive programming',
    'software engineering',
    'workshops',
    'hackathons',
  ],
  sameAs: [
    'https://github.com/ietbitmesra',
    'https://www.linkedin.com/company/iet-on-campus-bit-mesra/posts/',
    'https://www.instagram.com/ietbitmesra/',
  ],
};

export function toAbsoluteUrl(pathOrUrl = '/', baseUrl = SITE_CONFIG.url) {
  if (!pathOrUrl) return baseUrl;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function constructMetadata({
  title,
  description,
  image,
  canonicalUrl = '/',
  type = 'website',
  noIndex = false,
  keywords,
} = {}) {
  const resolvedTitle = title ? `${title} | ${SITE_CONFIG.name}` : SITE_CONFIG.fullTitle;
  const resolvedDescription = description || SITE_CONFIG.description;
  const resolvedCanonical = toAbsoluteUrl(canonicalUrl);
  const resolvedImage = toAbsoluteUrl(image || SITE_CONFIG.ogImage);
  const resolvedKeywords = Array.isArray(keywords)
    ? keywords.join(', ')
    : keywords || SITE_CONFIG.keywords.join(', ');
  const robots = noIndex ? 'noindex, nofollow' : 'index, follow';

  return {
    title: resolvedTitle,
    description: resolvedDescription,
    keywords: resolvedKeywords,
    canonical: resolvedCanonical,
    robots,
    openGraph: {
      type,
      url: resolvedCanonical,
      title: resolvedTitle,
      description: resolvedDescription,
      image: resolvedImage,
      siteName: SITE_CONFIG.name,
      locale: SITE_CONFIG.locale,
    },
    twitter: {
      card: 'summary_large_image',
      title: resolvedTitle,
      description: resolvedDescription,
      image: resolvedImage,
    },
  };
}

function upsertMeta(attrName, attrValue, content) {
  if (!content) return;
  let el = document.head.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel, href) {
  if (!href) return;
  let el = document.head.querySelector(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function updateDocumentMetadata(metadata) {
  if (typeof document === 'undefined' || !metadata) return;

  document.title = metadata.title;
  upsertMeta('name', 'description', metadata.description);
  upsertMeta('name', 'keywords', metadata.keywords);
  upsertMeta('name', 'robots', metadata.robots);
  upsertLink('canonical', metadata.canonical);

  upsertMeta('property', 'og:type', metadata.openGraph.type);
  upsertMeta('property', 'og:url', metadata.openGraph.url);
  upsertMeta('property', 'og:title', metadata.openGraph.title);
  upsertMeta('property', 'og:description', metadata.openGraph.description);
  upsertMeta('property', 'og:image', metadata.openGraph.image);
  upsertMeta('property', 'og:site_name', metadata.openGraph.siteName);
  upsertMeta('property', 'og:locale', metadata.openGraph.locale);

  upsertMeta('name', 'twitter:card', metadata.twitter.card);
  upsertMeta('name', 'twitter:title', metadata.twitter.title);
  upsertMeta('name', 'twitter:description', metadata.twitter.description);
  upsertMeta('name', 'twitter:image', metadata.twitter.image);
}

export function getRootSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'IET Student Chapter, BIT Mesra',
    alternateName: SITE_CONFIG.name,
    url: SITE_CONFIG.url,
    logo: toAbsoluteUrl(SITE_CONFIG.logo),
    description: SITE_CONFIG.description,
    sameAs: SITE_CONFIG.sameAs,
  };
}

export function getBreadcrumbSchema(items = []) {
  if (!items.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: toAbsoluteUrl(item.path),
    })),
  };
}
