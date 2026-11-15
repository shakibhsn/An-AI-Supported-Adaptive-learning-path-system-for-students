/** Public API of the ai-assistant feature: other features and shared code import from here, never from files inside the folder. */
export { AssistantProvider } from './AssistantContext';
export { default as FloatingAssistant } from './components/FloatingAssistant';
export { useAssistantTarget } from './AssistantContext';
export { useHideAssistant } from './AssistantContext';
