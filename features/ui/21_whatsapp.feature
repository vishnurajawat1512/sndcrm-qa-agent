@ui @regression @whatsapp
Feature: WhatsApp module (SCRUM-437)
  Chats, media, deleting, templates, per-franchisee WHAPI channels (SCRUM-426) and message status.
  Sending reaches real phones: @whatsapp-live scenarios run only with WA_TEST_NUMBER set to a
  number the team controls. All other scenarios only read.

  Background:
    Given I am logged in as "admin"

  # ---------------------------------------------------------------- chat list
  Scenario: Chats are listed by contact name or phone number, not by WhatsApp ID
    When I open Messaging
    Then no chat in the list should be named by a raw WhatsApp ID

  Scenario: Chat previews show the last message's text
    When I open Messaging
    Then no chat preview should show a raw message type instead of text

  # ---------------------------------------------------------------- media
  Scenario: The composer accepts image, video, audio and PDF files
    When I open Messaging
    And I open the WhatsApp chat "Test message with media"
    Then the composer should accept image, video, audio and PDF attachments

  Scenario: Received media shows a preview or download
    When I open Messaging
    And I open the WhatsApp chat "Test message with media"
    Then media messages in the chat should show a preview or a download link

  # ---------------------------------------------------------------- delete, status
  # By design (SCRUM-458, Not Required).
  @by-design
  Scenario: A sent message can be deleted within the window, or the UI explains why not
    When I open Messaging
    And I open the WhatsApp chat "Test message with media"
    Then a sent message should offer Delete, or explain why it can no longer be deleted

  Scenario: Sent messages show their delivery status
    When I open Messaging
    And I open the WhatsApp chat "Test message with media"
    Then every sent message should show its delivery status

  # ---------------------------------------------------------------- templates
  # By design (SCRUM-459 and SCRUM-462, Not Required).
  @by-design
  Scenario: Quick reply templates can be used, created and edited
    When I open Messaging
    And I open the WhatsApp chat "Test message with media"
    Then the quick reply templates should be listed
    And the templates should use the CRM's own merge tags
    And templates should be creatable and editable from Messaging

  # ---------------------------------------------------------------- channels (SCRUM-426)
  @api
  Scenario: Each franchisee has its own WHAPI channel
    Then each isolation franchisee should have its own WHAPI channel

  @api
  Scenario: A franchisee's WhatsApp credentials are not available from another franchisee
    Then a user working in franchisee "A" should not get franchisee "B"'s WhatsApp credentials

  @api
  Scenario: The WHAPI auth token is not exposed to franchisee users
    Then the WhatsApp credentials API should not return the WHAPI auth token to a franchisee user

  @api
  Scenario Outline: Franchisee <tenant>'s WhatsApp channel is connected
    Then franchisee "<tenant>"'s WhatsApp channel should be connected

    Examples:
      | tenant |
      | A      |
      | B      |

  # ---------------------------------------------------------------- live (WA_TEST_NUMBER)
  @whatsapp-live
  Scenario: A sent message appears in another open session without a refresh and is delivered
    Given a second session has the WhatsApp test chat open
    When I send a unique WhatsApp text to the test number
    Then the other session should show the message within 10 seconds without a refresh
    And the message should reach "delivered" status
