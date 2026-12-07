@api @regression @isolation @isolation:privileged
Feature: Privileged operations are closed to ordinary franchisee users
  Token-minting and admin-only management operations must be refused for a franchisee user,
  whatever franchisee they work in. getMockAuthToken and getMockInviteToken forge a session
  for any user id, so a franchisee user reaching them is a privilege-escalation path. Global
  message templates (SCRUM-212) are Admin/Manager only; transcription entitlement and pricing
  (SCRUM-337) are Super Admin only.

  Background:
    Given the shared isolation franchisees are configured

  Scenario Outline: <identity> working in <own> cannot use privileged operations
    When the "<identity>" identity works in franchisee "<own>"
    Then privileged operations should be denied:
      | operation                  |
      | getMockAuthToken           |
      | getMockInviteToken         |
      | createMessageTemplate      |
      | deleteMessageTemplate      |
      | transcriptionEntitlements  |
      | updateTranscriptionPricing |

    Examples:
      | identity | own |
      | shared   | A   |
