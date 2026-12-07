@api @regression @session
Feature: Session tokens
  The API accepts only session tokens it issued for a sign-in. Logging out is covered in
  features/ui/23_session_and_access.feature.

  @negative
  Scenario: A made-up session token is refused
    Then the API should refuse a made-up session token

  @negative
  Scenario: A token the API issues for another user cannot be used as that user's session
    Then a token the API issues for another user should not work as that user's session
