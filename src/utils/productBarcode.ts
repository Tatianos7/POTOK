// Treat GTINs as strings; never discard leading zeroes or infer a unit.
export function validProductBarcode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code=value.trim();
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return null;
  const digits=Array.from(code,Number);
  const check=digits.pop()!;
  const sum=digits.reverse().reduce((n,d,i)=>n+d*(i%2===0?3:1),0);
  return (10-sum%10)%10===check?code:null;
}
