import { useId, type ReactNode } from 'react';

type Props = {
  label: string;
  labels: string[];
  panels: ReactNode[];
  selected: number;
  onSelect: (index: number) => void;
};

export function ClassroomTabs({ label, labels, panels, selected, onSelect }: Props) {
  const id = useId();
  return <>
    <div className="classroom-tabs" role="tablist" aria-label={label}>
      {labels.map((text, index) => <button key={text} type="button" role="tab"
        id={id + '-tab-' + index} aria-controls={id + '-panel-' + index}
        aria-selected={selected === index} tabIndex={selected === index ? 0 : -1}
        onClick={() => onSelect(index)} onKeyDown={event => {
          const count = labels.length;
          const next = { ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count, Home: 0, End: count - 1 }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          onSelect(next);
          document.getElementById(id + '-tab-' + next)?.focus();
        }}>{text}</button>)}
    </div>
    {panels.map((panel, index) => <div key={index} role="tabpanel" tabIndex={0}
      id={id + '-panel-' + index} aria-labelledby={id + '-tab-' + index}
      hidden={selected !== index}>{panel}</div>)}
  </>;
}
