@ui @regression @isolation @isolation:switching
Feature: Switching franchisee leaves nothing from the previous one
  The shared user (Dispatcher in A, Manager in B) sees only the selected franchisee's data, with
  that franchisee's role, and nothing from the previous franchisee stays on screen, in lists,
  or in global search after switching. A second session is not affected by switching.

  Background:
    Given the shared isolation franchisees are configured
    And each franchisee has isolation fixtures created through the API
    And I am logged in as "admin"
    When I sign into staging as the shared franchisee user

  Scenario Outline: Switching from <from> to <to> leaves no <from> data behind
    When the shared user switches from franchisee "<from>" to "<to>" after viewing its client
    Then no franchisee "<from>" data should remain on screen in franchisee "<to>"

    Examples:
      | from | to |
      | A    | B  |
      | B    | A  |

  Scenario: Switching franchisee in one session does not change another session
    When a second, separate session of the shared user switches to franchisee "B"
    Then the first session should still be in franchisee "A" with only its own data
