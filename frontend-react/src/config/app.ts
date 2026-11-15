/**
 * Deployment-level configuration (brand, institution, current term). Everything that would differ for another term or another institution lives
 * here, never inside a component. Each value can be overridden at build time with a VITE_* variable (frontend-react/.env), without code changes.
 * Courses and topics are NOT configured here: they always come from the API (GET /courses), so a new course needs no frontend change at all.
 */
const env = import.meta.env;

export const appConfig = {
  brand: { name: 'LearnSight', tagline: 'An AI Adaptive Learning Path System for Students' },
  institution: {
    name: env.VITE_INSTITUTION_NAME || 'United International University',
    shortName: env.VITE_INSTITUTION_SHORT || 'UIU',
    department: env.VITE_DEPARTMENT_NAME || 'Department of Computer Science & Engineering',
    departmentShort: env.VITE_DEPARTMENT_SHORT || 'CSE Department',
    emailExample: env.VITE_EMAIL_EXAMPLE || 'yourname@bscse.uiu.ac.bd',
  },
  term: env.VITE_CURRENT_TERM || 'Fall Semester 2026',
} as const;
