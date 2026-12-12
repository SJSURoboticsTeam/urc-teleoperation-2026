import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
  // Mount the real component without antenna hardware or Socket.IO traffic.
  await page.route('**/spinner-test', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<div id="spinner"></div><script type="module">
      import React from '/node_modules/.vite/deps/react.js';
      import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
      import RefreshRuntime from '/@react-refresh';
      RefreshRuntime.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => (type) => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const { default: NumberSpinner } = await import('/src/components/antenna/numberspinner.jsx');
      window.spinnerChanges = [];
      function Harness() {
        const [value, setValue] = React.useState(10);
        const [options, setOptions] = React.useState({});
        window.setSpinnerOptions = setOptions;
        return React.createElement(NumberSpinner, {
          label: 'Angle', value, min: 0, max: 360, step: 5, size: 'small',
          onValueChange: (next) => { window.spinnerChanges.push(next); setValue(next); },
          ...options,
        });
      }
      ReactDOM.createRoot(document.getElementById('spinner')).render(React.createElement(Harness));
    </script>`,
  }));
  // Load Vite once so its React dependency prebundles are available.
  await page.goto('/');
  await page.goto('/spinner-test');
  await expect(page.getByRole('spinbutton', { name: 'Angle' })).toHaveValue('10');
});

test('steps with buttons and keyboard and respects bounds', async ({ page }) => {
  const input = page.getByRole('spinbutton', { name: 'Angle' });
  await page.getByRole('button', { name: 'Increase' }).click();
  await expect(input).toHaveValue('15');
  await input.press('ArrowUp');
  await expect(input).toHaveValue('20');
  await input.press('ArrowDown');
  await page.getByRole('button', { name: 'Decrease' }).click();
  await expect(input).toHaveValue('10');
  await input.fill('359');
  await input.press('ArrowUp');
  await expect(input).toHaveValue('360');
  await expect(page.getByRole('button', { name: 'Increase' })).toBeDisabled();
  await input.fill('1');
  await input.press('ArrowDown');
  await expect(input).toHaveValue('0');
  await expect(page.getByRole('button', { name: 'Decrease' })).toBeDisabled();
});

test('keeps incomplete input local and clamps on commit', async ({ page }) => {
  const input = page.getByRole('spinbutton', { name: 'Angle' });
  await input.fill('');
  await input.fill('-');
  await input.fill('invalid');
  expect(await page.evaluate(() => window['spinnerChanges'])).toEqual([]);
  await input.press('Tab');
  await expect(input).toHaveValue('10');
  await input.fill('999');
  expect(await page.evaluate(() => window['spinnerChanges'])).toEqual([]);
  await input.press('Enter');
  await expect(input).toHaveValue('360');
  await input.fill('-5');
  await input.press('Tab');
  await expect(input).toHaveValue('0');
  await input.fill('1.');
  await expect(input).toHaveValue('1.');
  await input.fill('1.5');
  await input.press('Tab');
  await expect(input).toHaveValue('1.5');
  expect(await page.evaluate(() => window['spinnerChanges'])).toEqual([360, 0, 1, 1.5]);
});

test('supports disabled and read-only states and decimal steps', async ({ page }) => {
  const input = page.getByRole('spinbutton', { name: 'Angle' });
  await page.evaluate(() => window['setSpinnerOptions']({ disabled: true }));
  await expect(input).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Increase' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Decrease' })).toBeDisabled();
  await page.evaluate(() => window['setSpinnerOptions']({ readOnly: true }));
  await expect(input).not.toBeEditable();
  await input.press('ArrowUp');
  await expect(input).toHaveValue('10');
  await page.evaluate(() => window['setSpinnerOptions']({ step: 0.1 }));
  await input.fill('0.2');
  await input.press('ArrowUp');
  await expect(input).toHaveValue('0.3');
});
