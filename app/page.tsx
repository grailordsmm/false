import { redirect } from 'next/navigation'

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams
  redirect(view === 'models' ? '/models' : '/models/create')
}
