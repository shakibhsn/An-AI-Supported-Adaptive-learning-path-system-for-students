// The quick academic prompts and explain styles of the Phase 1 assistant, kept word for word (existing content is preserved).
// This list is CONTENT, not code: adding prompts for a new course (its lower-case course code) adds that course's filter button automatically.
export interface QuickPrompt { key: string; q: string; course: string; topic: string }

export const QUICK_PROMPTS: QuickPrompt[] = [
  { key: 'dsa_head', q: 'Why set newNode->next = head first?', course: 'dsa', topic: 'Linked Lists' },
  { key: 'dsa_o1', q: 'Why is head deletion O(1) in linked lists?', course: 'dsa', topic: 'Linked Lists' },
  { key: 'dsa_bst', q: 'BST in-order vs pre-order traversal', course: 'dsa', topic: 'Trees' },
  { key: 'dsa_cqueue', q: 'Circular queue modulo (rear+1)%N logic', course: 'dsa', topic: 'Queues' },
  { key: 'dsa_vsarray', q: 'Why use Linked List instead of Array?', course: 'dsa', topic: 'Linked Lists' },
  { key: 'oop_vtable', q: 'How does VTable Dynamic Dispatch work?', course: 'oop', topic: 'Polymorphism' },
  { key: 'oop_interface', q: 'When to use Interface vs Abstract Class?', course: 'oop', topic: 'Interfaces' },
  { key: 'oop_super', q: 'Why super() must be first line in constructor?', course: 'oop', topic: 'Constructors' },
  { key: 'oop_access', q: 'Protected vs package-private modifiers', course: 'oop', topic: 'Access Modifiers' },
  { key: 'oop_encap', q: 'Best practice: Encapsulation with setters', course: 'oop', topic: 'Encapsulation' },
  { key: 'spl_bytes', q: 'Why ptr + 1 advances by 4 bytes for int*?', course: 'spl', topic: 'Pointers' },
  { key: 'spl_dangling', q: 'How to eliminate Dangling Pointers after free()?', course: 'spl', topic: 'Deallocation' },
  { key: 'spl_deref', q: 'Difference between *ptr = 10 and ptr = &val', course: 'spl', topic: 'Dereferencing' },
  { key: 'spl_malloc', q: 'Why must malloc() return be checked against NULL?', course: 'spl', topic: 'Dynamic Memory' },
  { key: 'spl_arrow', q: 'When to use arrow (->) vs dot (.) in C structs?', course: 'spl', topic: 'Structures' },
];

export type ExplainStyle = 'simple' | 'detailed' | 'example' | 'step_by_step';
export const EXPLAIN_STYLES: { style: ExplainStyle; button: string; bubble: string }[] = [
  { style: 'simple', button: 'Simply', bubble: 'Explain Simply' },
  { style: 'detailed', button: 'In Detail', bubble: 'Explain in Detail' },
  { style: 'example', button: 'With an Example', bubble: 'Give an Example' },
  { style: 'step_by_step', button: 'Step-by-Step', bubble: 'Show Step-by-Step' },
];
