/**
 * A deliberately small, manually vetted directory of names and capabilities.
 * This is not the private Macro Skills repository or its instruction files.
 * Suggested skills do not install, execute or obtain access to anything.
 */
export type SkillSuggestion = {
  name: string; capability: string; group: 'design' | 'engineering' | 'media';
};
const SKILLS: Array<SkillSuggestion & { words: RegExp }> = [
  { name: 'macro-web-build', capability: 'Responsive frontend structure and usable layouts', group: 'design', words: /\b(web|website|landing|frontend|responsive|layout|html|design)\b/gi },
  { name: 'threejs', capability: 'Realtime dimensional visuals and 3D interfaces', group: 'design', words: /\b(3d|threejs|three\.js|webgl|geometry|lighting|scene)\b/gi },
  { name: 'pstack', capability: 'Engineering diagnosis, tests and verification', group: 'engineering', words: /\b(debug|debugging|bug|fix|test|tests|benchmark|performance|regression)\b/gi },
  { name: 'gstack', capability: 'Project review, browser QA and release preparation', group: 'engineering', words: /\b(qa|review|release|deploy|deployment|plan|roadmap|quality|browser)\b/gi },
  { name: 'mstack', capability: 'Domain modeling and maintainable implementation planning', group: 'engineering', words: /\b(architecture|requirements|refactor|refactoring|domain|maintainable|design|code)\b/gi },
  { name: 'hyperframes', capability: 'Planning timed graphics and HTML-based animation', group: 'media', words: /\b(video|reel|motion|animation|animated|captions|explainer|render)\b/gi },
];
export function suggestSkills(task: string): SkillSuggestion[] {
  const bounded = task.trim().slice(0, 1000);
  return SKILLS.map(({ words, ...skill }) => {
    const score = (bounded.match(words) || []).length;
    return { score, skill };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name))
    .slice(0, 3).map(x => x.skill);
}
