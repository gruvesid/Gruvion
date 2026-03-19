import { OrbitLoader } from '@/components/orbit-loader';

export default function AuthLoading() {
  return (
    <div className="flex items-center justify-center w-full min-h-[400px]">
      <OrbitLoader size="md" />
    </div>
  );
}
