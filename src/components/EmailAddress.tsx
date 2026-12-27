/**
 * An email address in running text that never breaks inside a word like ".com": it moves to the next line whole, or breaks
 * after the "@". A long one is set smaller, and only a part longer than the whole line is broken anywhere.
 * `after` is punctuation that must stay on the address's last line.
 */
export function EmailAddress({ address, after = '' }: { address: string; after?: string }) {
  const at = address.lastIndexOf('@') + 1;
  const parts = at > 0 ? [address.slice(0, at), address.slice(at)] : [address];
  const long = Math.max(...parts.map((p) => p.length)) > 28;
  return (
    <span className={`font-semibold ${long ? 'text-xs' : ''}`}>
      {parts.map((part, i) => (
        <span key={i} className="inline-block max-w-full [overflow-wrap:anywhere]">
          {part}
          {i === parts.length - 1 && after}
        </span>
      ))}
    </span>
  );
}
