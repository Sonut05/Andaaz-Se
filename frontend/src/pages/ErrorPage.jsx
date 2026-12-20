import { useLocation, useSearchParams } from 'react-router-dom'
import ErrorStateCard from '../components/ErrorStateCard'

export default function ErrorPage({ defaultType = 'processing_failed' }) {
  const location = useLocation()
  const [searchParams] = useSearchParams()

  const type =
    location.state?.type || searchParams.get('type') || defaultType
  const message = location.state?.message
  const retryTo = location.state?.retryTo

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 items-center justify-center px-4 py-12 sm:px-6">
      <ErrorStateCard
        type={type}
        message={message}
        retryTo={retryTo}
        showDemoAction={type !== 'not_found'}
      />
    </div>
  )
}
