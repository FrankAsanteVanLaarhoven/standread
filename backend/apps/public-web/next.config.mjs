/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // No `env` block. The backend base URL is read on the server only; putting it
  // here would inline it into the client bundle along with anything else that
  // ever gets added beside it.
  poweredByHeader: false,
};
export default nextConfig;
