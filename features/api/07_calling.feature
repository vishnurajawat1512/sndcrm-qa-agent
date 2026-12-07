@api @regression @calling
Feature: Calling System module (SCRUM-434)
  End-to-end checks of the calling system that do not need a real handset, in the franchisee the
  admin works in. Ringing, softphone audio and played prompts are covered by manual cases.

  # ---------------------------------------------------------------- numbers, caller IDs, accounts
  # By design (SCRUM-446, closed 1 Dec 2026): Admin Franchisee keeps +1 424-401-7550 as its primary
  # masked number although the inventory assigns it to Franchisee 2. Excluded from the profiles.
  @by-design
  Scenario: Every number used for calls is assigned to this franchisee (SCRUM-327, SCRUM-341)
    Then every number the franchisee uses for calls should be assigned to it

  Scenario: Each department number belongs to exactly one department (SCRUM-327)
    Then each department number should belong to exactly one department

  Scenario: A number already used by a department is not offered to another department (SCRUM-327)
    Then numbers already used by a department should not be offered to other departments

  # By design (SCRUM-447, closed 1 Dec 2026): Admin Franchisee runs on the parent Twilio account.
  @by-design
  Scenario: The franchisee uses its own Twilio sub-account (SCRUM-341)
    Then the franchisee should use its own Twilio sub-account

  Scenario: The softphone offers caller IDs with one default
    Then the dialer should offer caller IDs with exactly one default

  Scenario: Call masking has an active primary and secondary number
    Then the masked number should be active with a primary and a secondary number

  Scenario: Callbacks are routed to an active department or a forward number
    Then callback routing should point at an active department or a forward number

  Scenario: An outbound call to an ordinary number is allowed
    Then an outbound call to an unused number should be allowed

  # ---------------------------------------------------------------- departments and call flow (SCRUM-332)
  Scenario: Department call-flow settings are saved and used for routing
    When I create a department with a greeting, a busy message, a 25 second ring timeout and 2 ring rounds
    Then reading the department should return those call-flow settings
    When I change the department's ring timeout to 15 seconds, stop outbound calls and forward overflow to an unused number
    Then the department and call routing should show the new settings
    When I clear the overflow forward number
    Then the department should have no overflow forward number
    When I deactivate the department
    Then call routing should list the department as inactive

  Scenario: A deleted department is no longer offered or routed to
    When I create a department with a greeting, a busy message, a 20 second ring timeout and 3 ring rounds
    And I delete the department
    Then the department should no longer be listed, offered or used for routing

  Scenario Outline: Department settings outside the allowed range are rejected: <case>
    When I try to create a department named "<name>" with a <ring> second ring timeout and <rounds> ring rounds
    Then the department should be rejected with "<message>"

    Examples:
      | case              | name     | ring | rounds | message                                     |
      | no name           |          | 20   | 3      | Department name is required                 |
      | ring timeout 9s   | <unique> | 9    | 3      | Ring timeout must be between 10 and 60 seconds |
      | ring timeout 61s  | <unique> | 61   | 3      | Ring timeout must be between 10 and 60 seconds |
      | 0 ring rounds     | <unique> | 20   | 0      | Ring rounds must be between 1 and 5         |
      | 6 ring rounds     | <unique> | 20   | 6      | Ring rounds must be between 1 and 5         |

  Scenario Outline: Department settings at the limits are accepted: <case>
    When I try to create a department named "<unique>" with a <ring> second ring timeout and <rounds> ring rounds
    Then the department should be created

    Examples:
      | case                         | ring | rounds |
      | shortest ring, fewest rounds | 10   | 1      |
      | longest ring, most rounds    | 60   | 5      |

  Scenario: Two departments cannot have the same name
    When I try to create a department with the name of an existing department
    Then the department should be rejected with "A department with this name already exists"

  # ---------------------------------------------------------------- members and Do Not Disturb (SCRUM-328)
  Scenario: Agents can be added to and removed from a department
    When I create a department with a greeting, a busy message, a 20 second ring timeout and 3 ring rounds
    And I add the call agent to the department
    Then the department should list the call agent and count 1 member
    When I remove the call agent from the department
    Then the department should have no members

  @agent-dnd
  Scenario: Do Not Disturb can be set for one department only
    When I create a department with a greeting, a busy message, a 20 second ring timeout and 3 ring rounds
    And the call agent is a member of that department
    And the call agent turns Do Not Disturb on for that department only
    Then the call agent should be on-DND in that department and unchanged in its other departments
    When the call agent turns Do Not Disturb off for that department only
    Then the call agent should be available in that department and unchanged in its other departments

  @agent-dnd
  Scenario: Do Not Disturb for all departments applies to every department
    When I create a department with a greeting, a busy message, a 20 second ring timeout and 3 ring rounds
    And the call agent is a member of that department
    And the call agent turns Do Not Disturb on for all departments
    Then the call agent should be on-DND in every department
    When the call agent turns Do Not Disturb off for all departments
    Then the call agent should be available in every department

  # ---------------------------------------------------------------- call history and metrics
  Scenario: Call history can be listed with each call's direction
    Then listing call history with each call's direction should succeed

  Scenario Outline: Call history filter "<filter>" returns only matching calls
    Then filtering call history by "<filter>" should only return matching calls

    Examples:
      | filter                 |
      | inbound                |
      | outbound               |
      | completed              |
      | no answer              |
      | recorded               |
      | longer than 60 seconds |
      | first department       |

  Scenario: Inbound and outbound calls add up to all calls
    Then inbound and outbound calls should add up to all calls

  Scenario: Call history pages through results
    Then the second page of call history should show different calls than the first

  Scenario: All-time call metrics match the call history
    Then the all-time call metrics should match the call history total

  Scenario: Today's call metrics count only today's calls
    Then today's call metrics should count only today's calls

  # ---------------------------------------------------------------- recordings, transcripts, AI analysis
  Scenario: Recorded calls have a recording
    Then the latest 20 recorded calls should each have a recording

  # Silent or very short calls finish with no conversation lines and are not analysed (analysis "none").
  Scenario: Transcribed calls show the conversation, and calls with no speech are not analysed
    Then the latest 5 transcribed calls should show the conversation

  Scenario: Transcribed calls with speech have an AI summary and call outcome (SCRUM-429)
    Then the latest 5 transcribed calls with speech from the last 14 days should have an AI summary and call outcome
