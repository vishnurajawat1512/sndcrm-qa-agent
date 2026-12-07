@ui @regression @2fa
Feature: Two-factor authentication with SMS code (SCRUM-290, SCRUM-441)
  2FA can be turned on from the dashboard banner ("Protect your account with SMS 2FA") or from the
  profile (avatar) menu. Once it is on, the phone number is locked: only an admin can change it,
  from Teams > member > Security Settings, and a change first texts a code to the old number,
  then to the new one.

  Scenarios without @otp never send a code: they open and cancel the dialogs and check that no
  code was requested. @otp scenarios text a real code and need a person to type it:
    HEADLESS=false OTP_MODE=manual npx cucumber-js --tags @otp

  # ---------------------------------------------------------------- dashboard banner
  Scenario Outline: A <role> without 2FA sees the dashboard banner linking to 2FA set-up
    Given I am logged in as "<role>"
    Then the dashboard should show the 2FA banner with an "Enable 2FA" link
    And the 2FA status API should report 2FA "off" for "<role>" and never return the full phone number

    @role:dispatch
    Examples: Dispatcher
      | role     |
      | dispatch |

    @role:manager
    Examples: Manager
      | role    |
      | manager |

    Examples: Admin (2FA off since 1 Dec 2026)
      | role  |
      | admin |

  Scenario Outline: The banner link opens 2FA set-up for a <role>
    Given I am logged in as "<role>"
    When I click "Enable 2FA" on the 2FA banner
    Then the 2FA enrolment dialog should ask for the country code and phone number, prefilled with my registered phone
    And the 2FA dialog should offer "Send code" and "Cancel"
    When I cancel the "enable" 2FA dialog
    Then no 2FA code should have been requested

    @role:dispatch
    Examples: Dispatcher
      | role     |
      | dispatch |

    @role:manager
    Examples: Manager
      | role    |
      | manager |

    Examples: Admin (2FA off since 1 Dec 2026)
      | role  |
      | admin |

  @role:dispatch
  Scenario: Dismissing the 2FA banner hides it and the choice is remembered
    Given I am logged in as "dispatch"
    When I dismiss the 2FA banner
    Then after reloading the dashboard the 2FA banner should be "hidden"

  # ---------------------------------------------------------------- profile menu
  Scenario Outline: The profile menu opens 2FA set-up for a <role>
    Given I am logged in as "<role>"
    Then my profile menu should offer "Enable 2FA"
    When I choose "Enable 2FA" in my profile menu
    Then the 2FA enrolment dialog should ask for the country code and phone number, prefilled with my registered phone
    When I cancel the "enable" 2FA dialog
    Then no 2FA code should have been requested

    @role:dispatch
    Examples: Dispatcher
      | role     |
      | dispatch |

    @role:manager
    Examples: Manager
      | role    |
      | manager |

    Examples: Admin (2FA off since 1 Dec 2026)
      | role  |
      | admin |

  Scenario: An admin without 2FA sees it as not enabled on their own member page
    # Admin has had 2FA off since 1 Dec 2026.
    Given I am logged in as "admin"
    When I open the Teams page of "my own"
    Then Security Settings should show 2FA "Not enabled"
    And the phone number should be editable
    And Security Settings should not offer "Change phone"

  # Needs a user with 2FA on (none in staging since admin turned it off on 1 Dec 2026). Excluded
  # from the profiles; run with --tags @needs-2fa-user once such a user is set up as "admin".
  @needs-2fa-user
  Scenario: A user who already has 2FA on is not asked to set it up again
    Given I am logged in as "admin"
    Then the dashboard should not show the 2FA banner
    And my profile menu should not offer "Enable 2FA"
    And the 2FA status API should report 2FA "on" for "admin" and never return the full phone number

  @role:dispatch
  Scenario: The set-up dialog does not send a code without a phone number
    Given I am logged in as "dispatch"
    When I click "Enable 2FA" on the 2FA banner
    And I clear the phone number in the 2FA enrolment dialog and click "Send code"
    Then the 2FA enrolment dialog should stay open and ask for a phone number
    When I cancel the "enable" 2FA dialog
    Then no 2FA code should have been requested

  # ---------------------------------------------------------------- phone number once 2FA is on
  # Needs a user with 2FA on (none in staging since admin turned it off on 1 Dec 2026). Excluded
  # from the profiles; run with --tags @needs-2fa-user once such a user is set up as "admin".
  @needs-2fa-user
  Scenario: Once 2FA is on, the phone number is locked on the member page
    Given I am logged in as "admin"
    When I open the Teams page of "my own"
    Then Security Settings should show 2FA "Enabled"
    And the phone number should be locked with the message "Phone number is locked while SMS 2FA is on. Use Change phone to verify a new number."

  Scenario: A member without 2FA keeps an editable phone number
    Given I am logged in as "admin"
    When I open the Teams page of "dispatch"
    Then Security Settings should show 2FA "Not enabled"
    And the phone number should be editable
    And Security Settings should not offer "Change phone"

  # Needs a user with 2FA on (none in staging since admin turned it off on 1 Dec 2026). Excluded
  # from the profiles; run with --tags @needs-2fa-user once such a user is set up as "admin".
  @needs-2fa-user
  Scenario: Changing a 2FA phone number first asks for a code sent to the old number
    Given I am logged in as "admin"
    When I open the Teams page of "my own"
    And I click "Change phone" in Security Settings
    Then the "change phone" 2FA dialog should say a code will be texted to the current number first
    And the "change phone" 2FA dialog should offer "Send code" and "Cancel"
    When I cancel the "change phone" 2FA dialog
    Then no 2FA code should have been requested

  # Needs a user with 2FA on (none in staging since admin turned it off on 1 Dec 2026). Excluded
  # from the profiles; run with --tags @needs-2fa-user once such a user is set up as "admin".
  @needs-2fa-user
  Scenario: Turning 2FA off asks for a code sent to the current number
    Given I am logged in as "admin"
    When I open the Teams page of "my own"
    And I click "Disable 2FA" in Security Settings
    Then the "disable" 2FA dialog should say a code will be texted to the current number first
    When I cancel the "disable" 2FA dialog
    Then no 2FA code should have been requested

  @role:dispatch
  Scenario: A Dispatcher cannot open Teams, so cannot change anyone's phone number
    Given I am logged in as "dispatch"
    Then I should be denied the Teams page and the admin's member page

  @role:dispatch
  Scenario: A Manager cannot open Teams, so cannot change anyone's phone number
    Given I am logged in as "dispatch"
    When I switch to franchisee "B" as "Manager"
    Then I should be denied the Teams page and the admin's member page

  # ---------------------------------------------------------------- SCRUM-290 / SCRUM-441 scope
  # By design (SCRUM-454, closed 22 Nov 2026): only SMS is in scope.
  @gap @by-design @role:dispatch
  Scenario: 2FA can be set up with an authenticator app, an email code or an SMS code
    Given I am logged in as "dispatch"
    When I click "Enable 2FA" on the 2FA banner
    Then the 2FA enrolment dialog should offer a choice of method: "authenticator, email, SMS"
    When I cancel the "enable" 2FA dialog

  # Open: SCRUM-471 (Blocked) – the Security Center is 'Coming Soon'.
  @gap
  Scenario: An admin can require users to set up 2FA
    Given I am logged in as "admin"
    Then the Security Center should let an admin require 2FA for users

  # ---------------------------------------------------------------- @otp: a person types the code
  @otp
  Scenario: Signing in with 2FA on asks for the SMS code
    Given I am on the login page
    When I log out and log in again as "admin"
    Then I should be asked for the 6-digit code sent to my phone
    And I type the code I receive and land on the dashboard

  @otp
  Scenario: Wrong codes are rejected and 5 wrong tries block sign-in
    Given I am on the login page
    When I log out and log in again as "admin"
    And I enter a wrong code 5 times
    Then each wrong code should be rejected and the last try should block further attempts
