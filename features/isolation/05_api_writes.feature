@api @regression @isolation @isolation:api
Feature: Records of the other franchisee cannot be changed or deleted
  Update and delete requests aimed at the other franchisee's disposable fixtures - including a
  request that submits the other franchisee's ID - must be rejected, and the owner must still
  see the records unchanged afterwards.

  Background:
    Given the shared isolation franchisees are configured
    And each franchisee has isolation fixtures created through the API

  Scenario Outline: <identity> working in <own> tries to change <target>'s records
    When the "<identity>" identity works in franchisee "<own>"
    Then writes against franchisee "<target>"'s records should be rejected and leave them unchanged:
      | operation                       |
      | updateClient                    |
      | updateJob (own franchiseeId)    |
      | updateJob (target franchiseeId) |
      | addJobNote                      |
      | createNote                      |
      | deleteJob                       |
      | deleteClient                    |

    Examples: Shared user (Dispatcher in A, Manager in B)
      | identity | own | target |
      | shared   | A   | B      |
      | shared   | B   | A      |

    Examples: Franchisee admin of both
      | identity | own | target |
      | admin    | A   | B      |
      | admin    | B   | A      |

    @single-tenant-user
    Examples: User who belongs to only one franchisee
      | identity      | own | target |
      | single-tenant | A   | B      |
      | single-tenant | B   | A      |
