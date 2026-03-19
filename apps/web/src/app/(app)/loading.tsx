import { OrbitLoader } from '@/components/orbit-loader';

export default function AppLoading() {
  return (
    <div className="flex-1 flex items-center justify-center min-h-[60vh]">
      <OrbitLoader size="lg" text="Loading..." />
    </div>
  );
}
