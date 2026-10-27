/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // No `env` block. Putting NQFIN_API_KEY here would inline it into the client
  // bundle, which is the single failure this application must not have.
  poweredByHeader: false,
};
export default nextConfig;
