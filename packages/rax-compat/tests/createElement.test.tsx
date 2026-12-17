/**
 * @vitest-environment jsdom
 */

import { afterEach, expect, it, describe, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createElement } from '../src/index';

describe('createElement', () => {
  afterEach(cleanup);

  it('basic', () => {
    const str = 'hello world';
    const wrapper = render(createElement(
      'div',
      null,
      str,
    ));
    expect(wrapper.container.childNodes[0].textContent).toBe(str);
  });

  it.each([
    ['onAppear', 'appear'],
    ['onDisappear', 'disappear'],
  ])('should work with %s', (prop, event) => {
    const handler = vi.fn();
    const { container } = render(createElement('div', { [prop]: handler }, 'hello world'));
    container.firstElementChild.dispatchEvent(new CustomEvent(event));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('component should not work with onAppear', () => {
    let appearFun = vi.spyOn({
      func: () => {
        expect(appearFun).toBeCalledTimes(0);
      },
    }, 'func');
    const str = 'hello world';

    const FunctionComponent = ({ onDisappear }) => {
      expect(typeof onDisappear).toBe('function');
      return createElement('div');
    };
    render(createElement(
      FunctionComponent,
      {
        onDisappear: appearFun,
      },
      str,
    ));
  });

  it('rpx should transform to vw', () => {
    const str = 'hello world';
    const wrapper = render(createElement(
      'div',
      {
        'data-testid': 'rpxTest',
        style: {
          width: '300rpx',
        },
      },
      str,
    ));

    const node = wrapper.queryByTestId('rpxTest');
    expect(node.style.width).toBe('40vw');
  });

  it('should work with value', () => {
    const str = 'hello world';
    const wrapper = render(createElement(
      'input',
      {
        'data-testid': 'valueTest',
        value: str,
      },
    ));

    const node = wrapper.queryByTestId('valueTest') as HTMLInputElement;
    expect(node.value).toBe(str);
  });

  it('preserves an empty maxlength without converting it to zero', () => {
    const str = 'hello world';
    const wrapper = render(createElement(
      'input',
      {
        'data-testid': 'maxlengthTest',
        value: str,
        maxlength: '',
      },
    ));

    const node = wrapper.getByTestId('maxlengthTest');
    expect(node.getAttribute('maxlength')).toBe('');
  });

  it('should normalize array type style', () => {
    const str = 'hello world';
    const wrapper = render(
      createElement(
        'div',
        {
          'data-testid': 'styleTest',
          // @ts-expect-error
          style: [
            {
              width: '300rpx',
            },
            {
              height: '300rpx',
            },
            {
              padding: '300rpx',
            },
          ],
        },
        str,
      ),
    );

    const node = wrapper.queryByTestId('styleTest');
    expect(node?.style.width).toBe('40vw');
    expect(node?.style.height).toBe('40vw');
    expect(node?.style.padding).toBe('40vw');
  });
});
