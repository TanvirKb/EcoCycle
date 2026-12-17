import "leaflet/dist/leaflet.css";
import "../frontend/shared/styles.css";

export const metadata = {
  title: "EcoCycle | Recycling and Waste Pickup",
  description: "Book waste pickups, manage collections, and earn recycling rewards.",
};

// This layout loads the common styles and wraps every screen, including the Leaflet map.
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
