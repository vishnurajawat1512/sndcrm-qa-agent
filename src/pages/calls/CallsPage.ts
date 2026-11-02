import { MessagingPage } from '../messaging/MessagingPage';

/** "Phone" in the sidebar – call history; same masking checks as messaging. */
export class CallsPage extends MessagingPage {
  readonly name = 'Calls';
  readonly route = '/calls';
}
