# Equipment handover procedure

| Document   | Revision | Date       | Status | Classification |
| ---------- | -------- | ---------- | ------ | -------------- |
| ENG-PR-001 | A        | YYYY-MM-DD | Draft  | Internal       |

## Purpose and scope

This example covers the transfer of a test bench from Engineering to Operations. It excludes commissioning and authorization to operate.

## Document control

| Role        | Responsibility      | Record  |
| ----------- | ------------------- | ------- |
| Engineering | Prepare the dossier | Draft   |
| Operations  | Check the equipment | Pending |
| Quality     | Decide on release   | Pending |

### Revision history

- A — Initial draft for review. Replace the sample values before issue.

## Preconditions and safety

Hold the transfer if the approved baseline or authorization is missing. Keep the bench out of service until the responsible role confirms release.

## Procedure

@flow Handover sequence | Identify bench | Check records | Review gaps | Decide release

1. Engineering compares the bench identifier with the approved equipment register.
2. Operations records the outcome of every required check on the handover form.
3. Quality reviews deviations and records a decision in the release register.

@page

## Verification and traceability

| Requirement | Acceptance criterion     | Evidence     | Result |
| ----------- | ------------------------ | ------------ | ------ |
| REQ-01      | Bench identifiers match  | Register     | Open   |
| REQ-02      | Every check has a result | Check record | Open   |

@bars Example review status (checks) | Accepted=8 | Pending=3 | Recheck=1

The chart uses illustrative counts. Replace them with verified data or remove the figure.

## Handover form

@field Equipment ID

@field Register reference and revision

- [x] Example only — draft prepared
- [ ] Identifiers match the approved register
- [ ] All required checks have recorded outcomes

@field Decision and date

@field Deviation record

## Deviations and recovery

Suspend handover on a discrepancy. Record the affected requirement and ask Quality to review the corrected evidence before resuming.

## References

List the approved register and recovery procedure by identifier, revision and section.
