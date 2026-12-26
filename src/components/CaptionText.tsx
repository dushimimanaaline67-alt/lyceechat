import { Fragment } from 'react';

export function CaptionText({
  text,
  onHashtagClick,
  onMentionClick,
}: {
  text: string;
  onHashtagClick?: (tag: string) => void;
  onMentionClick?: (username: string) => void;
}) {
  const parts = text.split(/(#[a-zA-Z0-9_]+|@[a-zA-Z0-9_]+)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('#') && part.length > 1) {
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onHashtagClick?.(part.slice(1))}
              className="text-[#0066FF] dark:text-[#60A5FA] font-semibold hover:underline"
            >
              {part}
            </button>
          );
        }
        if (part.startsWith('@') && part.length > 1) {
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onMentionClick?.(part.slice(1))}
              className="text-[#0066FF] dark:text-[#60A5FA] font-semibold hover:underline"
            >
              {part}
            </button>
          );
        }
        return <Fragment key={idx}>{part}</Fragment>;
      })}
    </>
  );
}
