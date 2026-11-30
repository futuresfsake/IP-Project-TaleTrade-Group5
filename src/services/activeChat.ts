// Which conversation is on screen, so its notifications are not repeated as a banner.
let activeChatId: string | null = null;

export const setActiveChat = (chatId: string | null) => {
  activeChatId = chatId;
};

export const getActiveChat = () => activeChatId;
