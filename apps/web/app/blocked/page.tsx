export const metadata = { title: 'Not available in your region' };
export default function Blocked() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 text-center">
      <div className="max-w-md">
        <p className="font-display text-5xl text-accent">451</p>
        <h1 className="mt-4 text-xl">This service is not available in your region.</h1>
        <p className="mt-2 text-sm text-muted">本服务不向您所在的地区提供。</p>
      </div>
    </div>
  );
}
