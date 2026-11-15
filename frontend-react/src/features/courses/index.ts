/** Public API of the courses feature: other features and shared code import from here, never from files inside the folder. */
export { CoursesProvider } from './CoursesContext';
export { addCoursesFor } from './hooks/useCoursesWithProgress';
export { useCourses } from './CoursesContext';
export { useCoursesWithProgress } from './hooks/useCoursesWithProgress';
