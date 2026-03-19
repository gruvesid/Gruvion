import { OrbitLoader } from '@/components/orbit-loader';

export default function RootLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <OrbitLoader size="lg" />
    </div>
  );
}
