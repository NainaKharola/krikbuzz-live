export const TEAM_A = {
  name: 'Mumbai Strikers',
  short: 'MUM',
  batters: [
    'R. Sharma',
    'I. Kishan',
    'S. Yadav',
    'T. Varma',
    'H. Pandya',
    'T. David',
    'N. Wadhera',
    'P. Chawla',
    'J. Bumrah',
    'G. Coetzee',
    'A. Madhwal',
  ],
  bowlers: ['J. Bumrah', 'G. Coetzee', 'H. Pandya', 'P. Chawla', 'A. Madhwal'],
};

export const TEAM_B = {
  name: 'Bengaluru Blazers',
  short: 'BLR',
  batters: [
    'V. Kohli',
    'F. du Plessis',
    'R. Patidar',
    'G. Maxwell',
    'C. Green',
    'D. Karthik',
    'M. Lomror',
    'K. Sharma',
    'M. Siraj',
    'Y. Dayal',
    'L. Ferguson',
  ],
  bowlers: ['M. Siraj', 'L. Ferguson', 'Y. Dayal', 'G. Maxwell', 'K. Sharma'],
};

export function getInningsTeams(innings) {
  if (innings === 1) {
    return { batting: TEAM_A, bowling: TEAM_B };
  }
  return { batting: TEAM_B, bowling: TEAM_A };
}
