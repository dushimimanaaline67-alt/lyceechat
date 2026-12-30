import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    window.setInterval(() => {
      registration.update().catch(() => {});
    }, 60 * 60 * 1000);
  },
});

function applyDynamicSeoTags(): void {
  if (typeof window === 'undefined') return;
  const pageUrl = `${window.location.origin}${window.location.pathname}`;
  const ogImageUrl = `${window.location.origin}/pwa-512x512.png`;

  let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', pageUrl);

  let ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
  if (!ogUrl) {
    ogUrl = document.createElement('meta');
    ogUrl.setAttribute('property', 'og:url');
    document.head.appendChild(ogUrl);
  }
  ogUrl.setAttribute('content', pageUrl);

  const ogImage = document.querySelector<HTMLMetaElement>('meta[property="og:image"]');
  if (ogImage) ogImage.setAttribute('content', ogImageUrl);

  const twitterImage = document.querySelector<HTMLMetaElement>('meta[name="twitter:image"]');
  if (twitterImage) twitterImage.setAttribute('content', ogImageUrl);

  const ldScript = document.querySelector<HTMLScriptElement>('script[type="application/ld+json"]');
  if (ldScript?.textContent) {
    try {
      const data = JSON.parse(ldScript.textContent) as { '@graph'?: Record<string, unknown>[] };
      if (Array.isArray(data['@graph'])) {
        data['@graph'].forEach((node) => {
          node.url = pageUrl;
        });
        ldScript.textContent = JSON.stringify(data);
      }
    } catch {
      // Leave static JSON-LD intact if parsing fails
    }
  }
}

applyDynamicSeoTags();

createRoot(document.getElementById('root')!).render(<App />);
