interface AiOutputProps {
  text: string;
  isLoading: boolean;
  className?: string;
  mono?: boolean;
}

export const AiOutput = ({ text, isLoading, className, mono }: AiOutputProps) => {
  if (!isLoading && !text) return null;

  return (
    <div
      className={`rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50 p-5 leading-relaxed ${
        mono ? "font-mono text-sm whitespace-pre" : "text-[15px] whitespace-pre-wrap"
      } ${className ?? ""}`}
    >
      {!text && isLoading ? (
        <span className="inline-flex items-center gap-1.5 text-gray-400 dark:text-gray-500">
          <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:0ms]" />
          <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:150ms]" />
          <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:300ms]" />
        </span>
      ) : (
        <>
          {text}
          {isLoading && (
            <span className="inline-block w-[2px] h-[1.1em] bg-current animate-pulse align-text-bottom ml-0.5" />
          )}
        </>
      )}
    </div>
  );
};
