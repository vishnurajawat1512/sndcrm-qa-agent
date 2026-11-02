import { SELECTOR, TEXT } from '../../support/constants';
import { BasePage } from '../BasePage';
import { messagingLocators } from './messaging.locators';

export class MessagingPage extends BasePage {
  readonly name: string = 'Messaging';
  readonly route: string = '/messaging';
  readonly el = messagingLocators;
  protected readonly readyElement = this.el.container;

  /** All phone-number-looking strings currently rendered (used for masking assertions). */
  async visiblePhoneNumbers(): Promise<string[]> {
    const text = await this.page.locator(SELECTOR.pageContent).innerText();
    return [...text.matchAll(TEXT.phoneNumber)].map((m) => m[0].replace(/\D/g, '').slice(-10));
  }
}
