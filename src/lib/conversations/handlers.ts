import {currentAccount} from '../accounts/auth';
import {listConversations,readConversation,saveConversation,deleteConversation} from './store';
import {createConversationHandlers} from './http';
export const conversationHandlers=createConversationHandlers({currentAccount,listConversations,readConversation,saveConversation,deleteConversation});
