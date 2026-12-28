// The CodeOni mark, as codeoni.com declares it, served from here because the page policy allows images from
// this service only.
const MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect x="2" y="2" width="124" height="124" rx="30" fill="#14121E"/><path d="M25 54 Q12 33 33 15 Q27 35 46 43 L35 57Z M103 54 Q116 33 95 15 Q101 35 82 43 L93 57Z" fill="#FF8B24"/><path d="M45 66 L27 80 L45 94 M83 66 L101 80 L83 94 M73 59 L55 101" fill="none" stroke="#FF8B24" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const ICON_CACHE_SECONDS = 86_400;

// The headers of an icon: cacheable, unlike a page, and allowed to load nothing.
export function imageHeaders(type: string): Record<string, string> {
  return {
    'Content-Type': type,
    'Cache-Control': `public, max-age=${ICON_CACHE_SECONDS}`,
    'Content-Security-Policy': "default-src 'none'",
    'X-Content-Type-Options': 'nosniff',
  };
}

export function favicon(): Response {
  return new Response(MARK, { headers: imageHeaders('image/svg+xml') });
}
