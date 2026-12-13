/* eslint-disable @next/next/no-img-element */

export function Avatar({
  url,
  name,
  size = 40,
}: {
  url?: string | null;
  name?: string | null;
  size?: number;
}) {
  const label = (name ?? '?').trim();
  const initial = label.charAt(0).toUpperCase() || '?';

  if (url) {
    return (
      <img
        src={url}
        alt={label || 'Avatar'}
        width={size}
        height={size}
        className="shrink-0 rounded-full border border-gray-200 object-cover"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full bg-blue-100 font-semibold text-blue-700"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {initial}
    </div>
  );
}
