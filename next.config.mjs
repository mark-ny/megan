/** @type {import('next').NextConfig} */
const fontFiles = [
  '4UaBrEBBsgltGn71syLhx6g.woff2',
  'i7dMIFZifjKcF5UAWdDRaPpZUFWaHg.woff2',
  'i7dNIFZifjKcF5UAWdDRYERMR3K_.woff2',
  'i7dPIFZifjKcF5UAWdDRYEF8RQ.woff2',
  'i7dSIFZifjKcF5UAWdDRYERE_FeqHCSR.woff2',
];
const posterFiles = ['hero.jpg', 'cine.jpg', 'metrics.jpg', 'tech.jpg', 'footer.jpg'];
const cache = (source, value) => ({ source, headers: [{ key: 'Cache-Control', value }] });
const immutable = 'public, max-age=31536000, immutable';
const nextConfig = {
  reactStrictMode: true,
  async headers() {
    return [
      cache('/megan-template/optimized/v1/:path*', immutable),
      ...fontFiles.map(file => cache('/megan-template/' + file, immutable)),
      // These are stable public artwork, not account content. Non-versioned
      // posters can be updated; keep their browser cache short.
      ...posterFiles.map(file => cache('/megan-template/' + file, 'public, max-age=3600, s-maxage=86400')),
    ];
  },
};
export default nextConfig;
