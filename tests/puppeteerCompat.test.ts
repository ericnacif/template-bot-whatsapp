import { describe, expect, it } from 'vitest';
import { installPuppeteerCompat } from '../src/messaging/puppeteerCompat.ts';

class FakeBrowser {
    connected = true;
}

describe('installPuppeteerCompat', () => {
    it('adds isConnected() on top of the connected getter', () => {
        const fake = { Browser: FakeBrowser };
        expect(installPuppeteerCompat(() => fake)).toBe(true);
        const browser = new FakeBrowser() as FakeBrowser & { isConnected(): boolean };
        expect(browser.isConnected()).toBe(true);
        browser.connected = false;
        expect(browser.isConnected()).toBe(false);
    });

    it('leaves a Puppeteer that still has isConnected() alone', () => {
        class OldBrowser {
            isConnected(): boolean {
                return true;
            }
        }
        expect(installPuppeteerCompat(() => ({ Browser: OldBrowser }))).toBe(false);
    });

    it('patches the copy of Puppeteer that whatsapp-web.js loads', () => {
        installPuppeteerCompat();
        expect(installPuppeteerCompat()).toBe(false);
    });
});
