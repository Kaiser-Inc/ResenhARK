/** Types a revealed word in at most 800 ms. CSS only, so reduced motion shows it at once. */
export function TypedWord({ word }: { word: string }) {
  const letters = Array.from(word);
  const step = Math.min(40, 760 / letters.length);
  return (
    <>
      <span className="sr-only">{word}</span>
      <span aria-hidden="true" data-typed-word="true">
        {letters.map((letter, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: the letters of a word never reorder
            key={index}
            className="whoami-letter"
            style={{ animationDelay: `${index * step}ms` }}
          >
            {letter}
          </span>
        ))}
      </span>
    </>
  );
}
