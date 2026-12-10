/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      { source: '/dashboard/create/video', destination: '/models/create', permanent: true },
      { source: '/dashboard/create', destination: '/models/create', permanent: true },
      { source: '/models/library', destination: '/models', permanent: true },
    ]
  },
}

module.exports = nextConfig
