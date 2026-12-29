export default function BrandIcon(){
  return <svg viewBox="-50 -50 100 100" aria-hidden="true"><g fill="currentColor"><path d="M1.5 23 1.5 33C1.5 38.5 6 43 11.5 43L16.5 43C22 43 26.5 38.5 26.5 33Q28 28 33 26.5C38.5 26.5 43 22 43 16.5L43 11.5C43 6 38.5 1.5 33 1.5L23 1.5Q12 12 1.5 23Z"/>{[90,180,270].map(a=><path key={a} transform={`rotate(${a})`} d="M1.5 23 1.5 33C1.5 38.5 6 43 11.5 43L16.5 43C22 43 26.5 38.5 26.5 33Q28 28 33 26.5C38.5 26.5 43 22 43 16.5L43 11.5C43 6 38.5 1.5 33 1.5L23 1.5Q12 12 1.5 23Z"/>)}</g></svg>;
}
