import type { Fragment as ReactFragment } from 'react';
// @ts-ignore
import { jsxDEV as _jsxDEV, Fragment as RuntimeFragment } from 'react/jsx-dev-runtime';
import { hijackElementProps } from './style.js';

const Fragment: typeof ReactFragment = RuntimeFragment;

/**
 * @param {*} type
 * @param {object} props
 * @param {string} key
 * @param {boolean} isStaticChildren
 * @param {object} source
 * @param {any} self
 */
function jsxDEV(
  type: any,
  props: object,
  key: string,
  isStaticChildren: boolean,
  source: object,
  self: any,
) {
  return _jsxDEV(type, hijackElementProps(props), key, isStaticChildren, source, self);
}

export { jsxDEV, Fragment };
