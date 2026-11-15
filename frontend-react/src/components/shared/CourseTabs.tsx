import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import type { Course } from '@/types/api';

/**
 * One tab per REAL course (a new course gets a tab automatically). The same component serves the Learning Materials, Course, Assessments, Gaps,
 * Study Plan and Progress screens, so they all look and behave the same. Built on the shadcn/ui Tabs primitive: arrow keys / Home / End move between
 * courses and Enter or Space opens one (manual activation, so moving the focus never navigates by itself). Active pill: deep orange, white text (AA).
 */
export default function CourseTabs({ courses, activeId, onSelect, variant = 'pill', label = 'Course', suffix = '' }: {
  courses: Course[]; activeId: string | undefined; onSelect: (course: Course) => void; variant?: 'pill' | 'underline'; label?: string; suffix?: string;
}) {
  return (
    <Tabs value={activeId ?? ''} activationMode="manual" onValueChange={(id) => { const c = courses.find((x) => x.id === id); if (c) onSelect(c); }}>
      <TabsList aria-label={label} className={variant === 'underline' ? 'flex gap-2 rounded-none border-0 border-b border-slate-200 bg-transparent p-0' : undefined}>
        {courses.map((c) => (
          <TabsTrigger
            key={c.id}
            value={c.id}
            className={variant === 'underline'
              ? cn('ls-tab-underline rounded-none border-b-2 border-transparent px-5 py-3 text-sm font-semibold text-slate-600 hover:bg-transparent hover:text-slate-900',
                'data-[state=active]:border-brand-500 data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-brand-700 data-[state=active]:shadow-none')
              : undefined}
          >
            {c.code.toUpperCase()}{suffix}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
