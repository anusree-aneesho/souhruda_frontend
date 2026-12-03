// src/components/common/AiLabAssistant/SuggestedPrompts.jsx
const prompts = ["Pending orders today", "Today's revenue", "Show patients", "Search doctors"];

export default function SuggestedPrompts({ onSelect, disabled = false }) {
  return (
    <div className="flex flex-wrap gap-2 border-t border-gray-100 bg-white px-3 pt-2.5">
      {prompts.map((prompt) => (
        <button
          key={prompt}
          type="button"
          disabled={disabled}
          onClick={() => onSelect(prompt)}
          className="rounded-full bg-violet-100 px-3 py-1.5 text-xs font-medium text-violet-700 transition-colors hover:bg-violet-200 disabled:opacity-50 cursor-pointer"
        >
          {prompt}
        </button>
      ))}
    </div>
  );
}