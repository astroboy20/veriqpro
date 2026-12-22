# Requirements Document

## Introduction

VeriQPro is a QR code-based product authentication platform targeting the FMCG (Fast-Moving Consumer Goods) sector. The platform enables manufacturers to generate cryptographically unique QR codes for their products and allows consumers to scan those codes to verify product authenticity, view product details, and earn gamification rewards. Manufacturers gain access to an analytics dashboard with real-time scanning insights and counterfeit alerts. An optional sustainability module awards points to consumers who scan QR codes at verified recycling centres. The system is designed as a lightweight, modular, mobile-first web application with open APIs for third-party integration.

The existing codebase is a Next.js 15 / React 19 application with Tailwind CSS, Recharts, and react-qr-code already in place. Requirements below describe the complete intended behaviour of the MVP.

---

## Glossary

- **System**: The VeriQPro platform as a whole (web application + backend APIs).
- **Manufacturer**: A business user who registers on VeriQPro to create product lines and generate QR codes.
- **Consumer**: An end-user who scans a QR code via a mobile browser or the web interface to verify a product.
- **QR_Generator**: The System subsystem responsible for creating and encrypting QR code payloads.
- **Authenticator**: The System subsystem responsible for decrypting and validating scanned QR code payloads.
- **Dashboard**: The manufacturer-facing analytics and management interface.
- **Reward_Engine**: The System subsystem responsible for calculating and updating Consumer reward points.
- **Leaderboard**: A ranked list of Consumers ordered by accumulated reward points.
- **Recycling_Module**: The optional System subsystem that awards points for scans performed at verified recycling centres.
- **Alert_Engine**: The System subsystem that detects and reports suspicious scan patterns.
- **API**: The RESTful or webhook interface exposed by the System for third-party integration.
- **Product_Line**: A logical grouping of products under the same SKU or brand created by a Manufacturer.
- **Batch**: A production run identified by a unique batch number, manufacturing date, and expiration date.
- **MFA**: Multi-factor authentication (email OTP as implemented in the existing `/otp` flow).
- **Encryption_Key**: A per-product secret used to sign QR code payloads, stored server-side only.
- **Scan_Event**: A record capturing the Consumer, timestamp, geographic location (if available), and QR code scanned.
- **Counterfeit_Threshold**: A configurable integer representing the maximum number of Scan_Events for a single QR code within a rolling 24-hour window before an alert is raised.
- **Recycling_Centre**: A physical location registered in the System as a verified recycling drop-off point.

---

## Requirements

### Requirement 1: Manufacturer Registration and Authentication

**User Story:** As a Manufacturer, I want to register a company account and authenticate securely, so that I can manage my product lines and QR codes safely.

#### Acceptance Criteria

1. THE System SHALL collect the following fields during Manufacturer registration: holder name, holder email, password, company name, company email, address, city, country, industry type, company size, year established, website URL, company description, and company logo.
2. WHEN a Manufacturer submits the registration form, THE System SHALL send a one-time password (OTP) to the registered email address within 60 seconds.
3. WHEN a Manufacturer submits a valid OTP, THE System SHALL activate the account and redirect the Manufacturer to the Dashboard.
4. IF a Manufacturer submits an OTP that has expired or is incorrect, THEN THE System SHALL display an error message and allow the Manufacturer to request a new OTP.
5. WHEN a registered Manufacturer submits valid credentials on the sign-in screen, THE System SHALL authenticate the session and redirect the Manufacturer to the Dashboard.
6. IF a Manufacturer submits invalid credentials, THEN THE System SHALL display an error message without revealing which field is incorrect.
7. THE System SHALL enforce password strength of at least 8 characters containing at least one uppercase letter, one lowercase letter, one digit, and one special character.
8. WHILE a Manufacturer session is active, THE System SHALL maintain authentication state across page navigations without requiring re-authentication.

---

### Requirement 2: Product Line Management

**User Story:** As a Manufacturer, I want to create and manage product lines, so that I can organise my products before generating QR codes for them.

#### Acceptance Criteria

1. WHEN a Manufacturer creates a new Product_Line, THE System SHALL require a product name, volume or unit size, and at least one image.
2. THE System SHALL display all Product_Lines belonging to the authenticated Manufacturer on the Product Line screen.
3. WHEN a Manufacturer submits a new Product_Line, THE System SHALL assign a unique product identifier and persist the record.
4. IF a Manufacturer attempts to create a Product_Line with a duplicate product name within the same account, THEN THE System SHALL display a validation error and prevent duplicate creation.
5. WHEN a Manufacturer selects a Product_Line, THE System SHALL display the full product details including name, unit size, associated image, and total QR codes generated.

---

### Requirement 3: QR Code Generation

**User Story:** As a Manufacturer, I want to generate unique, encrypted QR codes for my products, so that each physical unit can be individually authenticated.

#### Acceptance Criteria

1. WHEN a Manufacturer initiates code generation, THE QR_Generator SHALL require selection of a Product_Line, entry of a batch number, manufacturing date, and expiration date.
2. WHEN the Manufacturer confirms generation, THE QR_Generator SHALL create a payload containing: product identifier, batch number, manufacturing date, expiration date, a unique serial token, and a cryptographic signature.
3. THE QR_Generator SHALL sign each payload using HMAC-SHA256 with the product's Encryption_Key so that the signature cannot be reproduced without the server-side key.
4. THE System SHALL render the signed payload as a scannable QR code image on-screen and make it available for download as a PNG file.
5. THE System SHALL store each generated QR code record, including payload, generation timestamp, and Manufacturer account, in persistent storage.
6. IF a Manufacturer attempts to generate a QR code for a Product_Line that does not belong to their account, THEN THE System SHALL reject the request with an authorisation error.
7. THE QR_Generator SHALL guarantee that each serial token is globally unique; duplicate tokens SHALL NOT be persisted.

---

### Requirement 4: Product Authentication (Consumer Scan)

**User Story:** As a Consumer, I want to scan a product QR code using my mobile browser, so that I can verify the product is genuine and view its details.

#### Acceptance Criteria

1. WHEN a Consumer navigates to the scan URL encoded in a QR code, THE Authenticator SHALL decode and verify the cryptographic signature of the payload.
2. IF the cryptographic signature is valid, THEN THE Authenticator SHALL display the product name, batch number, manufacturing date, and expiration date to the Consumer.
3. IF the cryptographic signature is invalid or the serial token does not exist in the System, THEN THE Authenticator SHALL display a clear counterfeit warning message to the Consumer.
4. THE Authenticator SHALL record a Scan_Event for every scan attempt, regardless of whether the signature is valid or invalid.
5. WHEN a Consumer scans a valid QR code, THE System SHALL award the Consumer the configured points for that Scan_Event via the Reward_Engine.
6. WHERE a Consumer is not registered, THE System SHALL display product information and prompt the Consumer to register to earn rewards, without blocking access to authentication results.
7. THE Authenticator SHALL complete signature verification and display results within 3 seconds under normal network conditions.

---

### Requirement 5: Gamification – Points and Rewards

**User Story:** As a Consumer, I want to earn points for scanning authentic products, so that I am rewarded for verifying genuineness and discouraged from buying counterfeits.

#### Acceptance Criteria

1. WHEN a Consumer successfully authenticates a product, THE Reward_Engine SHALL credit the Consumer's account with a configurable number of points per scan (default: 10 points).
2. THE System SHALL display the Consumer's current total points balance on the Consumer profile screen.
3. THE Reward_Engine SHALL prevent duplicate point awards for the same QR code serial token scanned by the same Consumer within a 24-hour window.
4. THE System SHALL display a Leaderboard showing the top 20 Consumers ranked by total accumulated points.
5. THE System SHALL define milestone tiers (Bronze: 0–499 points, Silver: 500–1,999 points, Gold: 2,000–4,999 points, Platinum: 5,000+ points) and display the Consumer's current tier and progress to the next tier.
6. WHEN a Consumer reaches a new milestone tier, THE System SHALL display a congratulatory notification to the Consumer.
7. THE Leaderboard SHALL refresh at most every 60 seconds to reflect recent scan activity.

---

### Requirement 6: Analytics Dashboard for Manufacturers

**User Story:** As a Manufacturer, I want to view scanning trends and consumer behaviour insights, so that I can make data-driven decisions and detect counterfeit activity early.

#### Acceptance Criteria

1. THE Dashboard SHALL display the following summary metrics: total QR codes generated, number of active Product_Lines, QR codes generated in the current calendar month, and total verified Scan_Events.
2. THE Dashboard SHALL render a bar chart showing the number of QR codes generated per month for the previous 6 calendar months.
3. THE Dashboard SHALL display a breakdown of Scan_Events by Product_Line, showing absolute scan count and percentage of total scans.
4. THE Dashboard SHALL display a geographic distribution map or list showing the top 10 cities or countries from which Scan_Events originate, derived from Consumer-provided or IP-inferred location data.
5. WHEN the number of Scan_Events for a single QR code serial token exceeds the Counterfeit_Threshold within a rolling 24-hour window, THE Alert_Engine SHALL generate a real-time alert visible on the Dashboard.
6. WHEN a new alert is generated, THE System SHALL display the affected product name, serial token, scan count, and geographic location of scans in the alert detail view.
7. THE Dashboard SHALL allow a Manufacturer to configure the Counterfeit_Threshold value per Product_Line, with a minimum value of 2 and a default value of 5.
8. THE Dashboard data SHALL reflect Scan_Events that occurred within the previous 30 seconds (near-real-time refresh).

---

### Requirement 7: Recycling and Sustainability Module

**User Story:** As a Consumer, I want to earn extra points for scanning QR codes at verified recycling centres, so that I am incentivised to recycle responsibly.

#### Acceptance Criteria

1. WHERE the Recycling_Module is enabled for a Manufacturer's Product_Line, THE System SHALL display a "Recycle & Earn" option on the product authentication result screen.
2. WHEN a Consumer scans a QR code at a registered Recycling_Centre location, THE Reward_Engine SHALL award the Consumer a configurable recycling bonus (default: 20 points) in addition to the standard authentication points.
3. THE System SHALL verify that the Consumer's scan location is within 500 metres of a registered Recycling_Centre before awarding the recycling bonus.
4. THE System SHALL maintain a list of registered Recycling_Centres, each with a name, address, and geographic coordinates.
5. IF a Consumer scans a QR code outside the 500-metre radius of any registered Recycling_Centre, THEN THE Reward_Engine SHALL award only the standard authentication points and SHALL NOT award the recycling bonus.
6. THE Recycling_Module SHALL be independently toggleable per Product_Line by the Manufacturer without affecting other Product_Lines.

---

### Requirement 8: Secure Backend Architecture

**User Story:** As a Manufacturer, I want the platform to protect my product data and customer information, so that sensitive business and consumer data cannot be compromised.

#### Acceptance Criteria

1. THE System SHALL store all Encryption_Keys server-side and SHALL NOT transmit them to the client at any point.
2. THE System SHALL encrypt all data in transit using TLS 1.2 or higher.
3. THE System SHALL store passwords using a salted cryptographic hash algorithm (bcrypt with a minimum cost factor of 12).
4. WHEN a Manufacturer session token expires after 24 hours of inactivity, THE System SHALL require re-authentication.
5. THE System SHALL enforce role-based access control so that a Manufacturer can only access Product_Lines, QR codes, and analytics belonging to their own account.
6. THE System SHALL validate and sanitise all input fields at the API boundary before processing to prevent injection attacks.
7. THE System SHALL rate-limit authentication endpoints to a maximum of 10 requests per IP address per minute.
8. WHEN a Scan_Event is recorded, THE System SHALL store only a hashed or truncated form of any personally identifiable Consumer location data in compliance with applicable data-protection regulations.

---

### Requirement 9: API for Third-Party Integration

**User Story:** As a Manufacturer, I want to integrate VeriQPro with my existing ERP or inventory systems via an API, so that QR code generation and scan data can be automated without manual intervention.

#### Acceptance Criteria

1. THE System SHALL expose a RESTful API that allows authenticated third-party clients to: create Product_Lines, generate QR codes in bulk, and retrieve Scan_Event data.
2. THE System SHALL authenticate API clients using long-lived API keys issued per Manufacturer account.
3. WHEN an API client sends a bulk code generation request, THE QR_Generator SHALL process up to 1,000 codes per request and return all generated payloads in the response.
4. THE System SHALL version the API, with the initial release designated as v1, so that future changes do not break existing integrations.
5. THE System SHALL return structured error responses in JSON format containing an error code and human-readable message for all API error conditions.
6. IF an API client exceeds 500 requests per minute, THEN THE System SHALL respond with HTTP 429 and include a Retry-After header indicating when the client may resume requests.

---

### Requirement 10: Mobile-First Consumer Interface

**User Story:** As a Consumer, I want a fast, easy-to-use mobile interface, so that I can scan and authenticate products without friction.

#### Acceptance Criteria

1. THE System SHALL render the consumer-facing authentication result page fully within a viewport of 375px width without horizontal scrolling.
2. THE System SHALL achieve a Lighthouse Performance score of 80 or above on mobile for the product authentication result page.
3. THE System SHALL display product authentication results without requiring the Consumer to install a native application; a standard mobile browser SHALL suffice.
4. THE System SHALL support QR code scanning via the device camera through the browser's native camera API (no plugin required).
5. WHEN a Consumer's browser does not support the camera API, THE System SHALL display the product information if the Consumer manually navigates to the encoded URL.
6. THE System SHALL present all consumer-facing text at a minimum font size of 14px to meet basic readability standards.

---

### Requirement 11: Manufacturer Dashboard Responsiveness

**User Story:** As a Manufacturer, I want to access the analytics dashboard on a desktop browser, so that I can review detailed metrics on a larger screen.

#### Acceptance Criteria

1. THE Dashboard SHALL render correctly at viewport widths of 375px (mobile), 768px (tablet), and 1280px (desktop) without layout breakage.
2. THE Dashboard SHALL display all analytics charts with legible axis labels at each of the three supported viewport widths.
3. WHEN a Manufacturer accesses the Dashboard on a desktop viewport, THE System SHALL display the summary metric cards, bar chart, product breakdown, and geographic data in a multi-column layout.
4. WHEN a Manufacturer accesses the Dashboard on a mobile viewport, THE System SHALL stack all sections into a single-column layout to maintain usability.
