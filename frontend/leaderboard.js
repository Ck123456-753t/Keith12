const POINTS_RATE = 16;

const demoMembers = [
  {
    fullName: "David Mwangi",
    profilePicture: "https://i.pravatar.cc/300?img=12",
    wallets: {
      main: 120,
      transcription: 85,
      noteTaking: 95
    },
    withdrawals: [
      { amount: 100, status: "completed" },
      { amount: 50, status: "completed" }
    ]
  },
  {
    fullName: "Grace Achieng",
    profilePicture: "https://i.pravatar.cc/300?img=47",
    wallets: {
      main: 100,
      transcription: 100,
      noteTaking: 0
    },
    withdrawals: [
      { amount: 60, status: "completed" }
    ]
  },
  {
    fullName: "Samuel Kiptoo",
    profilePicture: "https://i.pravatar.cc/300?img=13",
    wallets: {
      main: 100,
      transcription: 0,
      noteTaking: 50
    },
    withdrawals: []
  }
];

const money = value =>
  "$" + Number(value).toFixed(2).replace(/\.00$/, "");

const points = value =>
  Math.round(Number(value) * POINTS_RATE)
    .toLocaleString("en-US");

function validBalance(value) {
  return value !== null &&
    value !== undefined &&
    value !== "" &&
    Number.isFinite(Number(value)) &&
    Number(value) > 0;
}

function createMemberCard(member, index) {
  const wallets = member.wallets || {};

  const walletTypes = [
    ["Main Wallet", wallets.main],
    ["Transcription", wallets.transcription],
    ["Note-taking", wallets.noteTaking]
  ];

  const availableWallets = walletTypes.filter(
    ([label, balance]) => validBalance(balance)
  );

  const totalPoints = availableWallets.reduce(
    (sum, [, balance]) =>
      sum + Math.round(Number(balance) * POINTS_RATE),
    0
  );

  const completedWithdrawals = (member.withdrawals || [])
    .filter(item => item.status === "completed")
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);

  const rank = index + 1;

  const card = document.createElement("article");
  card.className = "member-card";

  const heading = document.createElement("div");
  heading.className = "member-heading";

  const headingText = document.createElement("h2");
  headingText.textContent = "Member ranking";

  const badge = document.createElement("span");
  badge.className = "rank-badge";
  badge.textContent = `#${rank} ${rank === 1 ? "TOP MEMBER" : "RANKED MEMBER"}`;

  heading.append(headingText, badge);

  const profile = document.createElement("div");
  profile.className = "member-profile";

  const picture = document.createElement("img");
  picture.className = "profile-picture";
  picture.src = member.profilePicture || "/assets/default-avatar.png";
  picture.alt = member.fullName || "Member";
  picture.loading = "lazy";

  const details = document.createElement("div");

  const name = document.createElement("h3");
  name.className = "member-name";
  name.textContent = member.fullName || "Unnamed member";

  const description = document.createElement("p");
  description.className = "member-description";
  description.textContent = "PrimeTask Workspace Member";

  const score = document.createElement("div");
  score.className = "total-points";
  score.textContent = `${totalPoints.toLocaleString("en-US")} points`;

  details.append(name, description, score);
  profile.append(picture, details);

  card.append(heading, profile);

  if (availableWallets.length) {
    const divider = document.createElement("hr");
    divider.className = "member-divider";

    const title = document.createElement("h3");
    title.className = "section-title";
    title.textContent = "Wallet breakdown";

    const list = document.createElement("ul");
    list.className = "wallet-list";

    availableWallets.forEach(([label, balance]) => {
      const item = document.createElement("li");
      item.textContent =
        `${label}: ${money(balance)} = ${points(balance)} points`;
      list.appendChild(item);
    });

    card.append(divider, title, list);
  }

  if (completedWithdrawals > 0) {
    const section = document.createElement("section");
    section.className = "withdrawal-section";

    const title = document.createElement("h3");
    title.className = "section-title";
    title.textContent = "Withdrawal history";

    const amount = document.createElement("p");
    amount.className = "withdrawal-amount";
    amount.textContent =
      `Total withdrawals: ${money(completedWithdrawals)}`;

    section.append(title, amount);
    card.appendChild(section);
  }

  const total = document.createElement("div");
  total.className = "member-total";

  const label = document.createElement("span");
  label.textContent = "Total leaderboard points";

  const value = document.createElement("strong");
  value.textContent = totalPoints.toLocaleString("en-US");

  total.append(label, value);
  card.appendChild(total);

  picture.onerror = () => {
    picture.removeAttribute("src");
    picture.alt = "Profile picture unavailable";
  };

  return card;
}

async function loadLeaderboard() {
  const container = document.getElementById("leaderboardList");

  try {
    let members = demoMembers;

    if (window.PTW_LEADERBOARD_API) {
      const response = await fetch(window.PTW_LEADERBOARD_API, {
        credentials: "include",
        headers: {
          Accept: "application/json"
        }
      });

      if (!response.ok) {
        throw new Error("Unable to load leaderboard");
      }

      const result = await response.json();
      members = result.members || result.data || [];
    }

    const ranked = members
      .map(member => ({
        member,
        points: [
          member.wallets?.main,
          member.wallets?.transcription,
          member.wallets?.noteTaking
        ].reduce(
          (sum, value) =>
            sum + (validBalance(value)
              ? Math.round(Number(value) * POINTS_RATE)
              : 0),
          0
        )
      }))
      .sort((a, b) => b.points - a.points);

    container.replaceChildren();

    ranked.forEach(({ member }, index) => {
      container.appendChild(createMemberCard(member, index));
    });

    if (!ranked.length) {
      container.textContent = "No leaderboard members available.";
    }

  } catch (error) {
    console.error(error);
    container.textContent = "Unable to load leaderboard.";
  }
}

document.addEventListener("DOMContentLoaded", loadLeaderboard);
