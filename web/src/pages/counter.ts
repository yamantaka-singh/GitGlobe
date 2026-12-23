/**
 * Cloudflare Web Analytics counts the page views. It sets no cookies and stores nothing in the
 * browser. The security policy in `public/_headers` names both of its addresses.
 */
export const COUNTER_URL = 'https://static.cloudflareinsights.com/beacon.min.js';

/**
 * The token says whose page this is. It is no secret: every visitor's browser gets it.
 * Without `spa: false` each project that someone opens on the map counts as a page.
 */
export const COUNTER_SETTINGS = JSON.stringify({ token: '98d502c8da48458cbaaef71795eba4d4', spa: false });
