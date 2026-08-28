'use strict';

function calculate(input) {
  const source = String(input || '').trim().replace(/,/g, '.').replace(/π/g, 'pi');
  if (!source || source.length > 200) throw new Error('Expression vide ou trop longue');
  const tokens = source.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|[a-z]+|[()+\-*/%^]/gi);
  if (!tokens || tokens.join('').toLowerCase() !== source.replace(/\s+/g, '').toLowerCase()) throw new Error('Caractère non autorisé');
  let index = 0;

  const peek = () => tokens[index];
  const take = value => peek() === value ? (index++, true) : false;

  function expression() {
    let value = term();
    while (peek() === '+' || peek() === '-') {
      const op = tokens[index++];
      const right = term();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  }

  function term() {
    let value = power();
    while (['*', '/', '%'].includes(peek())) {
      const op = tokens[index++];
      const right = power();
      if ((op === '/' || op === '%') && right === 0) throw new Error('Division par zéro');
      value = op === '*' ? value * right : op === '/' ? value / right : value % right;
    }
    return value;
  }

  function power() {
    let value = unary();
    if (take('^')) value = value ** power();
    return value;
  }

  function unary() {
    if (take('+')) return unary();
    if (take('-')) return -unary();
    return primary();
  }

  function primary() {
    const token = peek();
    if (take('(')) {
      const value = expression();
      if (!take(')')) throw new Error('Parenthèse fermante manquante');
      return value;
    }
    if (/^\d/i.test(token || '')) {
      index += 1;
      return Number(token);
    }
    if (/^[a-z]+$/i.test(token || '')) {
      index += 1;
      const name = token.toLowerCase();
      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      if (!take('(')) throw new Error(`Fonction ${name} : parenthèse manquante`);
      const value = expression();
      if (!take(')')) throw new Error('Parenthèse fermante manquante');
      const functions = { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil };
      if (!functions[name]) throw new Error(`Fonction inconnue : ${name}`);
      return functions[name](value);
    }
    throw new Error(`Élément inattendu : ${token || 'fin'}`);
  }

  const result = expression();
  if (index !== tokens.length) throw new Error(`Élément inattendu : ${tokens[index]}`);
  if (!Number.isFinite(result) || Math.abs(result) > Number.MAX_SAFE_INTEGER * 1e10) throw new Error('Résultat hors limites');
  return result;
}

module.exports = { calculate };
